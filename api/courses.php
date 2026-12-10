<?php
/**
 * GET  api/courses.php?lang=sv|en[&utkast=1]
 * Alla kurser med sina spellistor (startsidan, sökningen och Studio).
 * Med utkast=1 kommer även utkast med, men bara för läraren.
 *
 * POST api/courses.php   JSON { name, code, description, color }
 * Läraren skapar en ny kurs, alltså en ny spellista. Svarar 201 med kursen
 * och en tom spellista. Samma regel för lärare som vid uppladdning. Kursens
 * lärare är den inloggade användaren och anges inte i anropet.
 *
 * En kurs ändras och tas bort med course.php?id=…
 */
require __DIR__ . '/lib.php';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    require_teacher('Bara lärare får skapa kurser');
    // Läraren kommer från inloggningen, inte från formuläret
    $course = add_course(course_fields(json_input()) + ['teacher' => current_user_name(), 'owner' => current_user()]);
    send_json(course_summary($course + ['editable' => true], lang()) + ['playlist' => []], 201);
}
if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    send_json(['error' => 'Metoden stöds inte', 'code' => 'method'], 405);
}

$lang = lang();
$drafts = wants_drafts();
$courses = array_map(
    fn($c) => course_summary($c, $lang) + ['playlist' => playlist($c['id'], $lang, $drafts)],
    content()['courses']
);

send_json($courses);
