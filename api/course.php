<?php
/**
 * GET    api/course.php?id=c1&lang=sv|en[&utkast=1]
 * En kurs och dess spellista (används av videosidan).
 * Med utkast=1 kommer även utkast med, men bara för läraren.
 *
 * PUT    api/course.php?id=…   JSON { name, code, description, color }
 * Läraren ändrar en kurs. Svarar med kursen och spellistan.
 *
 * DELETE api/course.php?id=…
 * Läraren tar bort en kurs och alla föreläsningar i den, med videor och
 * miniatyrer. Svarar { deleted: true, lectures: antal }.
 *
 * Bara kurser som lärare har skapat går att ändra och ta bort. Testdatan
 * svarar 403 med koden readonly.
 */
require __DIR__ . '/lib.php';

$id = (string) ($_GET['id'] ?? '');
$course = find_course($id);
if (!$course) {
    send_json(['error' => 'Kursen finns inte', 'code' => 'unknown'], 404);
}
$method = request_method();

if ($method === 'GET') {
    send_json(course_summary($course, lang()) + ['playlist' => playlist($id, lang(), wants_drafts())]);
}
if (!in_array($method, ['PUT', 'DELETE'], true)) {
    send_json(['error' => 'Metoden stöds inte', 'code' => 'method'], 405);
}
require_teacher('Bara lärare får ändra kurser');
if (empty($course['editable'])) {
    send_json(['error' => 'Testdatan går inte att ändra', 'code' => 'readonly'], 403);
}

if ($method === 'PUT') {
    $updated = update_course($id, course_fields(json_input(), $id));
    if (!$updated) {
        send_json(['error' => 'Kursen finns inte', 'code' => 'unknown'], 404);
    }
    send_json(course_summary($updated + ['editable' => true], lang()) + ['playlist' => playlist($id, lang(), true)]);
}

send_json(['deleted' => true, 'lectures' => delete_course($id)]);
