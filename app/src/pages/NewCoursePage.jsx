import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { postJson, refreshApi, sendJson, useApi } from '../api.js';
import { useI18n } from '../i18n.jsx';
import { RequireTeacher, useRole } from '../role.jsx';
import { addSubscription } from '../storage.js';
import { useTitle } from '../useTitle.js';
import { ErrorBox, Loading, NotFound } from '../components/Status.jsx';
import { DeleteIcon } from '../components/icons.jsx';

// Kursfärgen är bakgrund till vit text på miniatyrer och avatarer, så alla
// färger har minst 4,5:1 mot vitt (WCAG 1.4.3)
const COLORS = [
  ['blue', '#3b5bdb'], ['indigo', '#364fc7'], ['violet', '#7048e8'], ['purple', '#9c36b5'], ['pink', '#c2255c'],
  ['orange', '#c2410c'], ['green', '#277a36'], ['teal', '#0b7285'], ['gray', '#495057']
];
const EMPTY = { name: '', code: '', description: '' };
const MAX = { name: 100, code: 20, description: 1000 };

/*
 * Läraren skapar en ny kurs, alltså en ny spellista, eller redigerar och tar
 * bort en kurs som en lärare har skapat. Kursen syns direkt i sidomenyn och på
 * startsidan, och föreläsningar läggs till genom uppladdningen. Kursens lärare
 * är den inloggade användaren; servern sätter namnet. Testdatans kurser går
 * inte att ändra. Sidan laddas med React.lazy, som de andra lärarsidorna.
 */
export default function NewCoursePage() {
  return <RequireTeacher><CoursePage /></RequireTeacher>;
}

// key gör att formuläret och bekräftelsen börjar om när en annan kurs öppnas
export function EditCoursePage() {
  const { courseId } = useParams();
  return <RequireTeacher><CoursePage key={courseId} edit /></RequireTeacher>;
}

function CoursePage({ edit }) {
  const { courseId } = useParams();
  const { t } = useI18n();
  // Vid redigering behövs utkasten, så att antalet föreläsningar som tas bort blir rätt
  const { data: courses, error } = useApi(edit ? 'courses.php?utkast=1' : 'courses.php');
  // Sparas här, så att bekräftelsen finns kvar när en borttagen kurs har försvunnit ur datan
  const [result, setResult] = useState(null);
  const doneRef = useRef(null);
  useTitle(t(edit ? 'editCourse.title' : 'newCourse.title'));

  // När kursen är sparad eller borttagen flyttas fokus till bekräftelsen (WCAG 2.4.3)
  useEffect(() => { if (result) doneRef.current?.focus(); }, [result]);

  if (result) return <Done result={result} headingRef={doneRef} />;
  if (error) return <ErrorBox />;
  if (!courses) return <Loading />;
  const course = edit ? courses.find(c => c.id === courseId) : null;
  if (edit && !course) return <NotFound />;
  if (edit && !course.editable) {
    return (
      <div className="notice">
        <h1 className="page-title">{t('editCourse.title')}</h1>
        <p>{t('editCourse.readonly')}</p>
        <p><Link to="/studio">{t('upload.back')}</Link></p>
      </div>
    );
  }
  return <CourseForm key={course?.id || 'ny'} course={course} courses={courses} onDone={setResult} />;
}

function Done({ result, headingRef }) {
  const { t } = useI18n();
  const { kind, course } = result;
  const heading = { created: 'newCourse.done', saved: 'editCourse.done', deleted: 'editCourse.deleted' }[kind];
  const text = {
    created: t('newCourse.doneText', { name: course.name }),
    saved: t('editCourse.doneText', { name: course.name }),
    deleted: t('editCourse.deletedText', { name: course.name, n: result.lectures })
  }[kind];
  return (
    <div className="upload">
      <section className="upload-form" aria-labelledby="done-h">
        <h1 id="done-h" ref={headingRef} tabIndex={-1} className="page-title">{t(heading)}</h1>
        <p>{text}</p>
        <div className="form-actions">
          {kind === 'created' && <Link className="btn-primary" to={`/studio/ladda-upp?kurs=${course.id}`}>{t('newCourse.upload')}</Link>}
          {kind !== 'deleted' && <Link className={kind === 'created' ? 'btn-ghost' : 'btn-primary'} to={`/kurs/${course.id}`}>{t('newCourse.open')}</Link>}
          <Link className={kind === 'deleted' ? 'btn-primary' : 'btn-ghost'} to="/studio">{t('upload.back')}</Link>
        </div>
      </section>
    </div>
  );
}

function CourseForm({ course, courses, onDone }) {
  const { t, lang } = useI18n();
  const { name: me } = useRole();
  const [form, setForm] = useState(course ? { name: course.name, code: course.code, description: course.description || '' } : EMPTY);
  const [color, setColor] = useState(course?.color ?? null);
  const [errors, setErrors] = useState({});
  // phase: idle | saving | deleting | error
  const [job, setJob] = useState({ phase: 'idle' });
  const formRef = useRef(null);
  const busy = job.phase === 'saving' || job.phase === 'deleting';
  const url = course && `course.php?id=${encodeURIComponent(course.id)}`;

  // Förvald färg för en ny kurs: den första som ingen annan kurs har
  const used = new Set(courses.map(c => c.color.toLowerCase()));
  const chosen = color ?? (COLORS.find(([, hex]) => !used.has(hex)) ?? COLORS[0])[1];

  const set = (name, value) => {
    setForm(f => ({ ...f, [name]: value }));
    setErrors(e => ({ ...e, [name]: undefined }));
  };

  function validate() {
    const found = {};
    const code = form.code.trim().toLowerCase();
    if (!form.name.trim()) found.name = t('newCourse.err.name');
    if (!code) found.code = t('newCourse.err.code');
    else if (courses.some(c => c.id !== course?.id && c.code.toLowerCase() === code)) found.code = t('newCourse.err.codeTaken');
    return found;
  }

  function errorText(err) {
    if (err.code === 'readonly') return t('newCourse.err.readonly');
    const key = err.status === 403 ? 'forbidden' : ['invalid', 'save'].includes(err.code) ? err.code : 'server';
    return t(`newCourse.err.${key}`);
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const found = validate();
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      formRef.current.querySelector(`[name="${first}"]`)?.focus();
      return;
    }
    setJob({ phase: 'saving' });
    try {
      const body = { ...form, color: chosen };
      const saved = course ? await sendJson('PUT', url, body, lang) : await postJson('courses.php', body, lang);
      // Läraren som skapar kursen får den direkt under "My courses"
      if (!course) addSubscription(saved.id);
      refreshApi();
      onDone({ kind: course ? 'saved' : 'created', course: saved });
    } catch (err) {
      setJob({ phase: 'error', message: errorText(err) });
    }
  }

  // Kursens föreläsningar tas bort tillsammans med kursen, så antalet står i frågan
  async function remove() {
    const n = course.playlist.length;
    if (busy || !window.confirm(t('confirm.deleteCourse', { name: course.name, n }))) return;
    setJob({ phase: 'deleting' });
    try {
      const res = await sendJson('DELETE', url, null, lang);
      onDone({ kind: 'deleted', course, lectures: res.lectures });
      refreshApi();
    } catch (err) {
      setJob({ phase: 'error', message: err.code === 'readonly' ? t('newCourse.err.readonly') : t('delete.failed') });
    }
  }

  const field = name => ({
    id: `c-${name}`,
    name,
    value: form[name],
    maxLength: MAX[name],
    disabled: busy,
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `c-${name}-err` : undefined,
    onChange: e => set(name, e.target.value)
  });
  const fieldError = name => errors[name] && <span className="field-err" id={`c-${name}-err`}>{errors[name]}</span>;
  const saving = job.phase === 'saving';

  return (
    <div className="upload">
      <Link to="/studio" className="back-link">← {t('upload.back')}</Link>
      <h1 className="page-title">{t(course ? 'editCourse.title' : 'newCourse.title')}</h1>
      <p className="lead">{t('newCourse.intro')}</p>

      <form ref={formRef} className="upload-form" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="c-name">{t('newCourse.name')}</label>
          <input type="text" {...field('name')} />
          {fieldError('name')}
        </div>

        <div className="field-row course-row">
          <div className="field">
            <span className="field-label">{t('newCourse.teacher')}</span>
            {course
              ? <p className="field-static" id="c-teacher">{course.teacher}</p>
              : <p className="field-static" id="c-teacher">{me} <span className="card-meta">{t('newCourse.teacherFromLogin')}</span></p>}
          </div>
          <div className="field">
            <label htmlFor="c-code">{t('newCourse.code')}</label>
            <input type="text" placeholder="IT-2050" {...field('code')} />
            {fieldError('code')}
          </div>
        </div>

        <div className="field">
          <label htmlFor="c-description">{t('newCourse.description')}</label>
          <textarea rows="3" {...field('description')} />
        </div>

        <fieldset className="field">
          <legend>{t('newCourse.color')}</legend>
          <div className="swatches">
            {COLORS.map(([name, hex]) => (
              <label className="radio" key={hex}>
                <input type="radio" name="color" value={hex} checked={chosen === hex} disabled={busy} onChange={() => setColor(hex)} />
                <span className="swatch" style={{ background: hex }} aria-hidden="true" />
                {t(`color.${name}`)}
              </label>
            ))}
          </div>
        </fieldset>

        {job.phase === 'error' && <p className="upload-alert" role="alert">{job.message}</p>}
        <p className="sr-only" role="status">{busy ? t(course ? 'editCourse.saving' : 'newCourse.saving') : ''}</p>

        <div className="form-actions">
          <button type="submit" className="btn-primary" disabled={busy}>
            {course ? t(saving ? 'editCourse.saving' : 'editCourse.submit') : t(saving ? 'newCourse.saving' : 'newCourse.submit')}
          </button>
          {course && (
            <button type="button" className="btn-ghost danger" disabled={busy} onClick={remove}>
              <DeleteIcon /><span>{t('editCourse.delete')}</span>
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
