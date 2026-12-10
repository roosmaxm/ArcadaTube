/*
 * Rollen i gränssnittstesterna. Lokalt räknas alla som lärare (PHP:s
 * utvecklingsserver, se teacher_allowed() i api/lib.php), och rollen går inte
 * att byta i gränssnittet. För att prova studentvyn byter testet ut serverns
 * svar från api/me.php i webbläsaren.
 *
 *   const setRole = await mockRole(page);   // innan sidan öppnas
 *   await setRole('student');               // laddar om sidan som student
 *   await setRole('teacher');               // och som lärare igen
 *
 * Det är bara gränssnittet som påverkas: API:t svarar fortfarande som för en
 * lärare, så servern skickar inga utkast om appen inte ber om dem.
 */
export async function mockRole(page, start = 'teacher') {
  let student = start === 'student';
  await page.setRequestInterception(true);
  page.on('request', req => {
    if (student && req.url().includes('/api/me.php')) {
      return req.respond({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ user: 'student1', name: 'student1', teacher: false }) });
    }
    req.continue();
  });
  return async role => {
    student = role === 'student';
    await page.reload({ waitUntil: 'networkidle0' });
  };
}
