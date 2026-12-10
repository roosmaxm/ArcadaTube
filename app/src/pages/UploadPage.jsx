import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { refreshApi, useApi } from '../api.js';
import { chaptersValid } from '../data.js';
import { fmtMinutes, useI18n } from '../i18n.jsx';
import { RequireTeacher } from '../role.jsx';
import { useTitle } from '../useTitle.js';
import { cancelUpload, fmtBytes, uploadVideo } from '../upload.js';
import { probeVideo } from '../videoProbe.js';
import LectureFields from '../components/LectureFields.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import { ErrorBox, Loading } from '../components/Status.jsx';
import { PlusIcon, UploadIcon } from '../components/icons.jsx';

const EMPTY = { title: '', courseId: '', week: 1, description: '', status: 'publicerad', chapters: '' };

/*
 * Lärarens uppladdning, med samma fält som dialogen i prototyp A. Filen skickas
 * i bitar (upload.js), så att även videor på flera GB går igenom, och en
 * avbruten uppladdning kan fortsätta. Uppladdningen har en egen sida i stället
 * för prototypens dialog, eftersom den kan ta lång tid. Videons första bild
 * blir miniatyr. Med ?kurs=id i adressen är kursen redan vald.
 */
export default function UploadPage() {
  return <RequireTeacher><Upload /></RequireTeacher>;
}

function Upload() {
  const { t, lang } = useI18n();
  const { data: courses, error } = useApi('courses.php');
  const [params] = useSearchParams();
  useTitle(t('upload.title'));

  const [file, setFile] = useState(null);
  const [duration, setDuration] = useState(null);
  const [thumbnail, setThumbnail] = useState(null);
  const [form, setForm] = useState(() => ({ ...EMPTY, courseId: params.get('kurs') || '' }));
  const [errors, setErrors] = useState({});
  const [dragging, setDragging] = useState(false);
  // phase: idle | uploading | paused | error | done
  const [job, setJob] = useState({ phase: 'idle', received: 0 });
  const ctrl = useRef(null);
  const probe = useRef(null);
  const formRef = useRef(null);
  const doneRef = useRef(null);
  const uploading = job.phase === 'uploading';
  // Under en påbörjad uppladdning låses filen och uppgifterna, eftersom servern redan har tagit emot dem
  const locked = uploading || job.phase === 'paused' || (job.phase === 'error' && job.received > 0);

  // Varnar om fliken stängs mitt i en uppladdning
  useEffect(() => {
    if (!uploading) return;
    const warn = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [uploading]);

  // Lämnas sidan pausas uppladdningen; den kan fortsätta senare med samma fil
  useEffect(() => () => { ctrl.current?.abort(); probe.current?.cancel(); }, []);

  // När uppladdningen är klar flyttas fokus till bekräftelsen (WCAG 2.4.3)
  useEffect(() => { if (job.phase === 'done') doneRef.current?.focus(); }, [job.phase]);

  if (error) return <ErrorBox />;
  if (!courses) return <Loading />;
  // En föreläsning hör alltid till en kurs, så utan kurser visas bara vägen till en ny kurs
  if (courses.length === 0) {
    return (
      <div className="upload">
        <Link to="/studio" className="back-link">← {t('upload.back')}</Link>
        <h1 className="page-title">{t('upload.title')}</h1>
        <p className="lead">{t('upload.noCourses')}</p>
        <Link className="btn-primary" to="/studio/ny-kurs"><PlusIcon /><span>{t('studio.newCourse')}</span></Link>
      </div>
    );
  }

  const set = (name, value) => {
    setForm(f => ({ ...f, [name]: value }));
    setErrors(e => ({ ...e, [name]: undefined }));
  };

  function chooseFile(chosen) {
    if (locked || !chosen) return;
    setFile(chosen);
    setDuration(null);
    setThumbnail(null);
    setJob({ phase: 'idle', received: 0 });
    setErrors(e => ({ ...e, file: undefined }));
    if (!form.title) set('title', chosen.name.replace(/\.[^.]+$/, ''));
    // Längden och den första bilden läses i webbläsaren, innan något laddas upp.
    // En tidigare vald fil som inte hunnit läsas klart får inte skriva över den nya.
    probe.current?.cancel();
    const current = probeVideo(chosen);
    probe.current = current;
    current.duration.then(d => { if (probe.current === current) setDuration(d); });
    current.thumbnail.then(img => { if (probe.current === current) setThumbnail(img); });
  }

  function validate() {
    const found = {};
    if (!file) found.file = t('upload.err.file');
    else if (!/\.(mp4|webm)$/i.test(file.name)) found.file = t('upload.err.type');
    if (!form.title.trim()) found.title = t('upload.err.title');
    if (!courses.some(c => c.id === form.courseId)) found.courseId = t('upload.err.course');
    if (!chaptersValid(form.chapters)) found.chapters = t('upload.err.chapters');
    return found;
  }

  async function start(event) {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      formRef.current.querySelector(`[name="${first}"]`)?.focus();
      return;
    }
    ctrl.current = new AbortController();
    setJob(j => ({ ...j, phase: 'uploading', message: null }));
    try {
      // Längden och miniatyren är oftast redan lästa; annars väntar uppladdningen på dem
      const [length, image] = await Promise.all([probe.current?.duration, probe.current?.thumbnail]);
      const meta = { ...form, week: Number(form.week), duration: length ?? duration, thumbnail: image ?? undefined };
      const lecture = await uploadVideo(file, meta, {
        signal: ctrl.current.signal,
        onProgress: ({ received, resumed }) => setJob(j => ({ ...j, received, resumed }))
      });
      refreshApi();
      setJob({ phase: 'done', received: file.size, lecture });
    } catch (err) {
      if (err.name === 'AbortError') setJob(j => ({ ...j, phase: 'paused' }));
      else setJob(j => ({ ...j, phase: 'error', message: errorText(err) }));
    }
  }

  function errorText(err) {
    if (err.status === 403) return t('upload.err.forbidden');
    if (err.code === 'tooLarge') return t('upload.err.tooLarge', { max: fmtBytes(err.max, lang) });
    if (err.code === 'type') return t('upload.err.type');
    if (err.code === 'space') return t('upload.err.space');
    if (err.code === 'invalid') return t('upload.err.invalid');
    if (err.code === 'save') return t('upload.err.save');
    return t('upload.err.server');
  }

  async function cancel() {
    ctrl.current?.abort();
    await cancelUpload(file);
    setJob({ phase: 'idle', received: 0, message: t('upload.cancelled') });
  }

  // Nästa föreläsning hamnar oftast i samma kurs, så kursen behålls
  function reset() {
    setFile(null);
    setDuration(null);
    setThumbnail(null);
    setForm(f => ({ ...EMPTY, courseId: f.courseId }));
    setJob({ phase: 'idle', received: 0 });
  }

  if (job.phase === 'done') {
    const { lecture } = job;
    return (
      <div className="upload">
        <section className="upload-form" aria-labelledby="done-h">
          <h1 id="done-h" ref={doneRef} tabIndex={-1} className="page-title">{t('upload.done')}</h1>
          <p>{t(lecture.status === 'publicerad' ? 'upload.donePublished' : 'upload.doneDraft')}</p>
          <div className="form-actions">
            <Link className="btn-primary" to={`/kurs/${lecture.courseId}/${lecture.id}`}>{t('upload.watch')}</Link>
            <Link className="btn-ghost" to="/studio">{t('upload.back')}</Link>
            <button type="button" className="btn-ghost" onClick={reset}>{t('upload.another')}</button>
          </div>
        </section>
      </div>
    );
  }

  const percent = file ? Math.floor((job.received / file.size) * 100) : 0;
  const progressText = file ? t('upload.progress', { done: fmtBytes(job.received, lang), total: fmtBytes(file.size, lang), pct: percent }) : '';
  const field = name => ({
    id: `f-${name}`,
    name,
    value: form[name],
    disabled: locked,
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `f-${name}-err` : undefined,
    onChange: e => set(name, e.target.value)
  });
  const fieldError = name => errors[name] && <span className="field-err" id={`f-${name}-err`}>{errors[name]}</span>;
  const status = {
    uploading: job.resumed ? t('upload.resumed', { pct: percent }) : t('upload.uploading'),
    paused: t('upload.paused'),
    idle: job.message
  }[job.phase];

  return (
    <div className="upload">
      <Link to="/studio" className="back-link">← {t('upload.back')}</Link>
      <h1 className="page-title">{t('upload.title')}</h1>
      <p className="lead">{t('upload.intro')}</p>

      <form ref={formRef} className="upload-form" onSubmit={start} noValidate>
        <div className="field">
          <span className="field-label">{t('upload.file')}</span>
          <label
            className={`drop${dragging ? ' over' : ''}${locked ? ' is-locked' : ''}`}
            onDragOver={e => { e.preventDefault(); if (!locked) setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={e => { e.preventDefault(); setDragging(false); chooseFile(e.dataTransfer.files[0]); }}
          >
            <UploadIcon />
            <input
              type="file" name="file" className="sr-only" accept=".mp4,.webm,video/mp4,video/webm" disabled={locked}
              aria-invalid={errors.file ? true : undefined} aria-describedby={errors.file ? 'f-file-err' : undefined}
              onChange={e => chooseFile(e.target.files[0])}
            />
            <b>{file ? file.name : t('upload.drop')}</b>
            <span>{file ? [fmtBytes(file.size, lang), duration && fmtMinutes(duration)].filter(Boolean).join(' · ') : t('upload.fileHelp')}</span>
          </label>
          {fieldError('file')}
          {thumbnail && (
            <figure className="thumb-preview">
              <img src={thumbnail} alt="" />
              <figcaption className="card-meta">{t('upload.thumbnail')}</figcaption>
            </figure>
          )}
        </div>

        <LectureFields form={form} set={set} field={field} fieldError={fieldError} courses={courses} disabled={locked} />

        {job.phase !== 'idle' && (
          <div className="upload-progress">
            <ProgressBar value={job.received} max={file.size} label={t('upload.progressLabel')} text={progressText} />
            <p className="card-meta">{progressText}</p>
          </div>
        )}
        {job.phase === 'error' && <p className="upload-alert" role="alert">{job.message}</p>}
        <p className="sr-only" role="status">{status}</p>

        <div className="form-actions">
          {uploading
            ? <button type="button" className="btn-primary" onClick={() => ctrl.current?.abort()}>{t('upload.pause')}</button>
            : <button type="submit" className="btn-primary">{t(job.phase === 'paused' ? 'upload.continue' : job.phase === 'error' ? 'upload.retry' : 'upload.submit')}</button>}
          {(job.phase === 'paused' || job.phase === 'error') &&
            <button type="button" className="btn-ghost" onClick={cancel}>{t('upload.cancel')}</button>}
        </div>
      </form>
    </div>
  );
}
