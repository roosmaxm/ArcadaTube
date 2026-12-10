<?php
/**
 * Användarens egen data, sparad per konto så att den följer med mellan enheter:
 * tittarhistoriken (position i sekunder per föreläsning), sparade föreläsningar och
 * prenumerationer på kurser. Val som tema och autouppspelning hör till enheten och
 * sparas bara i webbläsaren.
 *
 * GET    api/userdata.php   { user, progress: { id: sekunder }, history: [id], saved: [id], subscriptions: [id] }
 * POST   api/userdata.php   JSON med ändringar, till exempel
 *                           { "progress": { "v2": 1140 }, "saved": { "v2": true }, "subscriptions": { "c1": false } }
 *                           Svarar med all data efter ändringen.
 * DELETE api/userdata.php   tar bort all data för användaren (också som POST med X-HTTP-Method-Override)
 *
 * Utan inloggning svarar API:t 401, och appen sparar då bara i webbläsaren.
 */

require __DIR__ . '/lib.php';

$user = data_user();
if ($user === null) {
    send_json(['error' => 'Ingen inloggning', 'code' => 'login'], 401);
}

$method = request_method();

if ($method === 'GET') {
    send_json(['user' => $user] + user_data_json(read_user_data($user)));
}

if ($method === 'DELETE') {
    $file = user_file($user);
    if (is_file($file) && !@unlink($file)) {
        send_json(['error' => 'Servern kunde inte ta bort datan', 'code' => 'save'], 500);
    }
    send_json(['deleted' => true]);
}

if ($method !== 'POST') {
    send_json(['error' => 'Metoden stöds inte', 'code' => 'method'], 405);
}

// Bara JSON tas emot. Ett formulär på en annan webbplats kan inte skicka
// application/json utan att webbläsaren först frågar servern (CORS preflight),
// och API:t godkänner inga sådana frågor.
if (!str_starts_with(strtolower((string) ($_SERVER['CONTENT_TYPE'] ?? '')), 'application/json')) {
    send_json(['error' => 'Ändringarna ska skickas som JSON', 'code' => 'type'], 415);
}

$changes = user_changes(json_input());
$data = update_user_data($user, fn(array $data) => apply_user_changes($data, $changes));
send_json(['user' => $user] + user_data_json($data));
