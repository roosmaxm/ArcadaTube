import { useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtTime, teacherOf } from '../data.js';
import { useI18n } from '../i18n.jsx';
import { countRender } from '../profile.js';
import { pct } from '../storage.js';

/*
 * Miniatyren är videons första bild (en JPEG från servern). Saknas bilden,
 * till exempel för kommande föreläsningar utan video, eller går den inte att
 * hämta, ritas miniatyren i CSS med kursens färg som tidigare. Bilden hämtas
 * först när den närmar sig skärmen, och rutans fasta bildförhållande gör att
 * sidan inte hoppar när den laddas (CLS).
 */
// priority: null (hämtas när bilden närmar sig skärmen), 'eager' eller 'high' (hämtas direkt, högst prioritet)
export function Thumbnail({ lecture, progress, mini, priority = null }) {
  const { t } = useI18n();
  const [broken, setBroken] = useState(false);
  const seen = progress ? pct(lecture, progress) : 0;
  const image = lecture.thumbnail && !broken;
  return (
    <div className={`at-thumb${mini ? ' mini' : ''}${image ? ' has-img' : ''}`} style={{ '--c': lecture.course.color }} aria-hidden="true">
      {image
        ? <img className="at-thumb-img" src={lecture.thumbnail} alt="" loading={priority ? 'eager' : 'lazy'}
            fetchPriority={priority === 'high' ? 'high' : undefined} decoding="async" onError={() => setBroken(true)} />
        : <>
            <span className="at-thumb-code">{lecture.course.code} · v{lecture.week}</span>
            <span className="at-thumb-title">{lecture.short || lecture.title}</span>
          </>}
      {lecture.duration ? <span className="at-thumb-dur">{fmtTime(lecture.duration)}</span> : null}
      {lecture.status !== 'publicerad' && <span className="at-thumb-draft">{t(`status.${lecture.status}`)}</span>}
      {seen > 0 && <span className="at-thumb-prog"><i style={{ width: `${seen}%` }} /></span>}
    </div>
  );
}

const watchUrl = lecture => `/kurs/${lecture.course.id}/${lecture.id}`;

// Kort i rutnätet på startsidan
export function VideoCard({ lecture, progress, priority }) {
  const { t } = useI18n();
  const { course } = lecture;
  const teacher = teacherOf(lecture);
  return (
    <Link to={watchUrl(lecture)} className="card-link">
      <Thumbnail lecture={lecture} progress={progress} priority={priority} />
      <div className="card-body">
        <span className="avatar" style={{ background: course.color }} aria-hidden="true">{teacher[0]}</span>
        <div>
          <h3 className="card-title">{lecture.title}</h3>
          <p className="card-meta">{course.name}<br />{teacher} · {t('course.week', { n: lecture.week })}</p>
        </div>
      </div>
    </Link>
  );
}

// Rad i listor, sökresultat och spellistan. I spellistan (inCourse) är kursen
// redan känd, så kursnamnet upprepas inte på varje rad.
export function RowCard({ lecture, progress, current, inCourse, children }) {
  countRender('spellistans rader');
  const { course } = lecture;
  return (
    <Link to={watchUrl(lecture)} className="row-card" aria-current={current ? 'true' : undefined}>
      <Thumbnail lecture={lecture} progress={progress} />
      <div>
        <h3 className="card-title">{lecture.title}</h3>
        {!inCourse && <p className="card-meta">{course.name} · {teacherOf(lecture)}</p>}
        {children}
      </div>
    </Link>
  );
}
