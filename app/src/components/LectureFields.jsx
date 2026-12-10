import { useI18n } from '../i18n.jsx';

/*
 * Föreläsningens uppgifter: titel, kurs, vecka, beskrivning och synlighet.
 * Samma fält används när en föreläsning laddas upp och när den redigeras.
 * field() och fieldError() kommer från sidan, som äger formulärets tillstånd.
 */
export default function LectureFields({ form, set, field, fieldError, courses, disabled }) {
  const { t } = useI18n();
  return (
    <>
      <div className="field">
        <label htmlFor="f-title">{t('upload.titleField')}</label>
        <input type="text" {...field('title')} />
        {fieldError('title')}
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="f-courseId">{t('upload.course')}</label>
          <select {...field('courseId')}>
            <option value="">{t('upload.chooseCourse')}</option>
            {courses.map(c => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}
          </select>
          {fieldError('courseId')}
        </div>
        <div className="field">
          <label htmlFor="f-week">{t('upload.week')}</label>
          <input type="number" min="1" max="20" {...field('week')} />
        </div>
      </div>

      <div className="field">
        <label htmlFor="f-description">{t('upload.description')}</label>
        <textarea rows="3" {...field('description')} />
      </div>

      {/* Hjälptexten och ett eventuellt fel läses båda upp när fältet får fokus */}
      <div className="field">
        <label htmlFor="f-chapters">{t('upload.chapters')}</label>
        <textarea rows="4" placeholder={'0:00 Introduktion\n5:30 …'} {...field('chapters')}
          aria-describedby={fieldError('chapters') ? 'f-chapters-help f-chapters-err' : 'f-chapters-help'} />
        <span className="field-help" id="f-chapters-help">{t('upload.chaptersHelp')}</span>
        {fieldError('chapters')}
      </div>

      <fieldset className="field">
        <legend>{t('upload.visibility')}</legend>
        {['publicerad', 'utkast'].map(value => (
          <label className="radio" key={value}>
            <input type="radio" name="status" value={value} checked={form.status === value} disabled={disabled}
              onChange={() => set('status', value)} />
            {t(value === 'utkast' ? 'upload.draft' : 'upload.published')}
          </label>
        ))}
      </fieldset>
    </>
  );
}
