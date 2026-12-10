import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { refreshApi, sendJson, useApi } from '../api.js';
import { chaptersToText, chaptersValid, lecturesOf } from '../data.js';
import { useI18n } from '../i18n.jsx';
import { RequireTeacher } from '../role.jsx';
import { useTitle } from '../useTitle.js';
import LectureFields from '../components/LectureFields.jsx';
import { ErrorBox, Loading, NotFound } from '../components/Status.jsx';
import { DeleteIcon } from '../components/icons.jsx';

/*
 * Läraren redigerar eller tar bort en uppladdad föreläsning. Fälten är desamma
 * som vid uppladdningen (LectureFields), men videon går inte att byta.
 * Testdatan går inte att ändra; servern kontrollerar det också.
 * Sidan laddas med React.lazy, som de andra lärarsidorna.
 */
// key gör att formuläret och bekräftelsen börjar om när en annan föreläsning öppnas
export default function EditLecturePage() {
  const { lectureId } = useParams();
  return <RequireTeacher><EditLecture key={lectureId} /></RequireTeacher>;
}

function EditLecture() {
  const { lectureId } = useParams();
  const { t } = useI18n();
  const { data: courses, error } = useApi('courses.php?utkast=1');
  // Sparas här, så att bekräftelsen finns kvar när föreläsningen har försvunnit ur datan
  const [result, setResult] = useState(null);
  const doneRef = useRef(null);
  useTitle(t('editLecture.title'));

  // Efter sparande eller borttagning flyttas fokus till bekräftelsen (WCAG 2.4.3)
  useEffect(() => { if (result) doneRef.current?.focus(); }, [result]);

  if (result) {
    const saved = result.kind === 'saved';
    return (
      <div className="upload">
        <section className="upload-form" aria-labelledby="done-h">
          <h1 id="done-h" ref={doneRef} tabIndex={-1} className="page-title">{t(saved ? 'editLecture.done' : 'editLecture.deleted')}</h1>
          {!saved && <p>{t('editLecture.deletedText', { title: result.title })}</p>}
          <div className="form-actions">
            {saved && <Link className="btn-primary" to={`/kurs/${result.lecture.courseId}/${result.lecture.id}`}>{t('upload.watch')}</Link>}
            <Link className={saved ? 'btn-ghost' : 'btn-primary'} to="/studio">{t('upload.back')}</Link>
          </div>
        </section>
      </div>
    );
  }
  if (error) return <ErrorBox />;
  if (!courses) return <Loading />;
  const lecture = lecturesOf(courses).find(l => l.id === lectureId);
  if (!lecture) return <NotFound />;
  if (!lecture.editable) {
    return (
      <div className="notice">
        <h1 className="page-title">{t('editLecture.title')}</h1>
        <p>{t('editLecture.readonly')}</p>
        <p><Link to="/studio">{t('upload.back')}</Link></p>
      </div>
    );
  }
  return <LectureForm key={lecture.id} lecture={lecture} courses={courses} onDone={setResult} />;
}

function LectureForm({ lecture, courses, onDone }) {
  const { t, lang } = useI18n();
  const [form, setForm] = useState({
    title: lecture.title, courseId: lecture.course.id, week: lecture.week, description: lecture.description || '', status: lecture.status,
    chapters: chaptersToText(lecture.chapters)
  });
  const [errors, setErrors] = useState({});
  // phase: idle | saving | deleting | error
  const [job, setJob] = useState({ phase: 'idle' });
  const formRef = useRef(null);
  const busy = job.phase === 'saving' || job.phase === 'deleting';
  const url = `lecture.php?id=${encodeURIComponent(lecture.id)}`;

  const set = (name, value) => {
    setForm(f => ({ ...f, [name]: value }));
    setErrors(e => ({ ...e, [name]: undefined }));
  };

  function errorText(err) {
    if (err.code === 'readonly') return t('editLecture.readonly');
    if (err.status === 403) return t('upload.err.forbidden');
    if (err.code === 'invalid') return t('upload.err.invalid');
    if (err.code === 'save') return t('upload.err.save');
    return t('editLecture.err.server');
  }

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const found = {};
    if (!form.title.trim()) found.title = t('upload.err.title');
    if (!courses.some(c => c.id === form.courseId)) found.courseId = t('upload.err.course');
    if (!chaptersValid(form.chapters)) found.chapters = t('upload.err.chapters');
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      formRef.current.querySelector(`[name="${first}"]`)?.focus();
      return;
    }
    setJob({ phase: 'saving' });
    try {
      const saved = await sendJson('PUT', url, { ...form, week: Number(form.week) }, lang);
      refreshApi();
      onDone({ kind: 'saved', lecture: saved });
    } catch (err) {
      setJob({ phase: 'error', message: errorText(err) });
    }
  }

  async function remove() {
    if (busy || !window.confirm(t('confirm.deleteLecture', { title: lecture.title }))) return;
    setJob({ phase: 'deleting' });
    try {
      await sendJson('DELETE', url, null, lang);
      onDone({ kind: 'deleted', title: lecture.title });
      refreshApi();
    } catch (err) {
      setJob({ phase: 'error', message: err.code === 'readonly' ? t('editLecture.readonly') : t('delete.failed') });
    }
  }

  const field = name => ({
    id: `f-${name}`,
    name,
    value: form[name],
    disabled: busy,
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `f-${name}-err` : undefined,
    onChange: e => set(name, e.target.value)
  });
  const fieldError = name => errors[name] && <span className="field-err" id={`f-${name}-err`}>{errors[name]}</span>;

  return (
    <div className="upload">
      <Link to="/studio" className="back-link">← {t('upload.back')}</Link>
      <h1 className="page-title">{t('editLecture.title')}</h1>
      <p className="lead">{t('editLecture.intro')}</p>

      <form ref={formRef} className="upload-form" onSubmit={save} noValidate>
        <LectureFields form={form} set={set} field={field} fieldError={fieldError} courses={courses} disabled={busy} />

        {job.phase === 'error' && <p className="upload-alert" role="alert">{job.message}</p>}
        <p className="sr-only" role="status">{busy ? t('editLecture.saving') : ''}</p>

        <div className="form-actions">
          <button type="submit" className="btn-primary" disabled={busy}>{t(job.phase === 'saving' ? 'editLecture.saving' : 'editLecture.submit')}</button>
          <button type="button" className="btn-ghost danger" disabled={busy} onClick={remove}><DeleteIcon /><span>{t('editLecture.delete')}</span></button>
        </div>
      </form>
    </div>
  );
}
