/* Hjälpfunktioner för kursdata från PHP-API:t */

// Alla föreläsningar i en lista, var och en med sin kurs
export const lecturesOf = courses => courses.flatMap(c => c.playlist.map(l => ({ ...l, course: c })));

export const isPlayable = lecture => lecture.status === 'publicerad';

// Läraren för en föreläsning: den som laddade upp den (från inloggningen), annars kursens lärare
export const teacherOf = (lecture, course = lecture.course) => lecture.uploader || course.teacher;

// Söker i titel, beskrivning, kurs och lärare; alla ord måste finnas med
export function searchLectures(lectures, query) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return lectures.filter(l => {
    const text = [l.title, l.description, l.course.name, l.course.code, l.course.teacher, l.uploader].join(' ').toLowerCase();
    return words.every(w => text.includes(w));
  });
}

// Kapitel som text, en rad per kapitel ("0:00 Introduktion"), i båda riktningar.
// Samma regel som parse_chapters() i api/lib.php.
const CHAPTER_LINE = /^(?:(\d+):)?(\d{1,2}):([0-5]\d)\s+(.+)$/;
export const chaptersValid = text => String(text || '').split(/\r?\n/).every(l => !l.trim() || CHAPTER_LINE.test(l.trim()));
export const chaptersToText = chapters => (chapters || []).map(c => `${fmtTime(c.t)} ${c.title}`).join('\n');

// 2297 → "38:17", 4000 → "1:06:40"
export function fmtTime(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), rest = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}
