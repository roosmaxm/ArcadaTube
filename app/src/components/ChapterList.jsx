import { memo } from 'react';
import { fmtTime } from '../data.js';
import { indexAt, useMedia } from '../player/mediaStore.js';
import { countRender } from '../profile.js';

/*
 * Kapitlen som klickbara rader med tidsstämpel under spelaren, som i prototypen
 * (segmenteringsprincipen, Mayer 2009). Det aktuella kapitlet markeras med
 * aria-current. Listan läser videons tid med useMedia() och renderas om bara
 * när kapitlet byts.
 */
// tick används bara av jämförelsevarianten i mätningen (?naiv), där sidan skickar videons tid som prop
const ChapterList = memo(function ChapterList({ store, chapters }) {
  countRender('kapitellistan');
  const active = useMedia(store, v => indexAt(chapters, v ? v.currentTime : 0));
  return (
    <ol className="chapters">
      {chapters.map((c, i) => (
        <li key={c.t}>
          <button type="button" aria-current={i === active ? 'true' : undefined}
            onClick={() => {
              // Fokus stannar i listan, så att man kan välja ett annat kapitel; spelaren rullas in i bild
              store.seek(c.t, true);
              store.ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }}>
            <span className="ch-time">{fmtTime(c.t)}</span>
            <span>{c.title}</span>
          </button>
        </li>
      ))}
    </ol>
  );
});

export default ChapterList;
