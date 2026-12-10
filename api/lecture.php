<?php
/**
 * PUT    api/lecture.php?id=…   JSON { title, courseId, week, description, status }
 * Läraren ändrar en uppladdad föreläsning. Flyttas den till en annan kurs
 * eller vecka hamnar den sist där. Svarar { id, courseId, status }.
 *
 * DELETE api/lecture.php?id=…
 * Läraren tar bort en uppladdad föreläsning och dess video och miniatyr.
 * Svarar { deleted: true }.
 *
 * Bara uppladdade föreläsningar går att ändra och ta bort. Testdatan svarar
 * 403 med koden readonly. Videofilen kan inte bytas; då laddas en ny upp.
 */
require __DIR__ . '/lib.php';

$method = request_method();
if (!in_array($method, ['PUT', 'DELETE'], true)) {
    send_json(['error' => 'Metoden stöds inte', 'code' => 'method'], 405);
}
require_teacher('Bara lärare får ändra föreläsningar');

$id = (string) ($_GET['id'] ?? '');
$matches = array_filter(content()['lectures'], fn($l) => $l['id'] === $id);
$lecture = reset($matches);
if (!$lecture) {
    send_json(['error' => 'Föreläsningen finns inte', 'code' => 'unknown'], 404);
}
if (empty($lecture['editable'])) {
    send_json(['error' => 'Testdatan går inte att ändra', 'code' => 'readonly'], 403);
}

if ($method === 'PUT') {
    $updated = update_uploaded_lecture($id, lecture_fields(json_input()));
    if (!$updated) {
        send_json(['error' => 'Föreläsningen finns inte', 'code' => 'unknown'], 404);
    }
    send_json(['id' => $updated['id'], 'courseId' => $updated['courseId'], 'status' => $updated['status']]);
}

delete_uploaded_lectures(fn($l) => $l['id'] === $id);
send_json(['deleted' => true]);
