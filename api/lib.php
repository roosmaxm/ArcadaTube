<?php
/**
 * Gemensamma hjälpfunktioner för JSON-API:t.
 *
 * Testdatan läses från ../testdata/content.json. Texter som finns på flera språk
 * lagras som {"sv": "...", "en": "..."} och översätts här, så att React-appen
 * alltid får färdiga strängar på det språk den ber om (?lang=sv|en).
 * I en senare version kan JSON-filen bytas mot en databas (PDO) utan att
 * appen behöver ändras.
 *
 * Föreläsningar som lärare laddar upp sparas för sig i data/uploads.json, och
 * kurser som lärare skapar i data/courses.json. Testdatan i content.json lämnas
 * alltså orörd och kan lätt återställas. Bara det som lärarna har lagt till går
 * att ändra och ta bort, och det märks med editable.
 *
 * Testdatan används bara lokalt, av testerna och mätningarna. Mappen testdata/
 * laddas inte upp till servern, och utan den visar sidan bara det som lärarna
 * har lagt till.
 */

const LANGS = ['sv', 'en'];
const UPLOADS_FILE = __DIR__ . '/data/uploads.json';
const COURSES_FILE = __DIR__ . '/data/courses.json';
const UPLOAD_DIR = __DIR__ . '/../uploads';

function content(): array
{
    static $data = null;
    if ($data === null) {
        $file = __DIR__ . '/../testdata/content.json';
        $data = is_file($file)
            ? json_decode(file_get_contents($file), true)
            : ['teachers' => [], 'courses' => [], 'lectures' => []];
        $editable = fn(array $list) => array_map(fn($item) => $item + ['editable' => true], $list);
        $data['courses'] = array_merge($data['courses'], $editable(read_list(COURSES_FILE)));
        $data['lectures'] = array_merge($data['lectures'], $editable(read_list(UPLOADS_FILE)));
    }
    return $data;
}

// Läser en lista som lärarna lägger till i (uploads.json eller courses.json) med
// ett delat lås, så att en fil som skrivs samtidigt aldrig läses halvfärdig
function read_list(string $file): array
{
    if (!is_file($file)) {
        return [];
    }
    $fp = fopen($file, 'r');
    flock($fp, LOCK_SH);
    $list = json_decode((string) stream_get_contents($fp), true);
    flock($fp, LOCK_UN);
    fclose($fp);
    return is_array($list) ? $list : [];
}

// Ändrar en lista (uploads.json eller courses.json). Filen låses medan den skrivs,
// så att två samtidiga anrop inte skriver över varandra. $change får listan som
// den ser ut under låset och returnerar [ny lista, resultat].
//
// Anroparen måste ha anropat content() innan: content() tar ett delat lås på
// samma fil och skulle annars vänta på vårt eget exklusiva lås för alltid.
//
// Får PHP inte skriva svarar API:t 500 med koden save. Går skrivningen inte
// igenom, till exempel för att kvoten är full, skrivs den gamla listan tillbaka,
// så att inget som redan fanns försvinner.
function update_list(string $file, callable $change)
{
    $fp = @fopen($file, 'c+');
    if (!$fp) {
        send_json(['error' => 'Servern kan inte spara i api/data/' . basename($file), 'code' => 'save'], 500);
    }
    flock($fp, LOCK_EX);
    $old = (string) stream_get_contents($fp);
    [$list, $result] = $change(json_decode($old, true) ?: []);
    $saved = write_all($fp, json_encode(array_values($list), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    if (!$saved) {
        write_all($fp, $old);
    }
    flock($fp, LOCK_UN);
    fclose($fp);
    if (!$saved) {
        send_json(['error' => 'Servern kunde inte spara api/data/' . basename($file), 'code' => 'save'], 500);
    }
    return $result;
}

// Lägger till en post sist i en lista. $make får listan och returnerar den nya posten.
function append_to_list(string $file, callable $make): array
{
    return update_list($file, function (array $list) use ($make) {
        $item = $make($list);
        $list[] = $item;
        return [$list, $item];
    });
}

// Ändrar posten med ett visst id. $edit får posten och returnerar den ändrade.
// Svarar null om posten inte finns.
function update_item(string $file, string $id, callable $edit): ?array
{
    return update_list($file, function (array $list) use ($id, $edit) {
        foreach ($list as $i => $item) {
            if ($item['id'] === $id) {
                $list[$i] = $edit($item, $list);
                return [$list, $list[$i]];
            }
        }
        return [$list, null];
    });
}

// Tar bort alla poster som $match säger ja till och returnerar dem
function remove_items(string $file, callable $match): array
{
    return update_list($file, function (array $list) use ($match) {
        $removed = array_values(array_filter($list, $match));
        return [array_filter($list, fn($item) => !$match($item)), $removed];
    });
}

// Ersätter innehållet i en öppen fil och svarar om allt kom fram
function write_all($fp, string $text): bool
{
    ftruncate($fp, 0);
    rewind($fp);
    $ok = @fwrite($fp, $text) === strlen($text);
    return fflush($fp) && $ok;
}

// Platsen efter den sista föreläsningen i en viss kurs och vecka
function next_order(array $lectures, string $courseId, int $week): int
{
    $order = 0;
    foreach ($lectures as $l) {
        if ($l['courseId'] === $courseId && $l['week'] === $week) {
            $order = max($order, $l['order']);
        }
    }
    return $order + 1;
}

// Lägger till en uppladdad föreläsning sist i sin vecka
function add_uploaded_lecture(array $lecture): array
{
    $seed = content()['lectures'];
    return append_to_list(UPLOADS_FILE, fn(array $list) =>
        ['id' => 'x' . bin2hex(random_bytes(4))] + $lecture
        + ['order' => next_order(array_merge($seed, $list), $lecture['courseId'], $lecture['week'])]);
}

// Ändrar en uppladdad föreläsning. Flyttas den till en annan kurs eller vecka
// hamnar den sist där.
function update_uploaded_lecture(string $id, array $fields): ?array
{
    $seed = content()['lectures'];
    return update_item(UPLOADS_FILE, $id, function (array $l, array $list) use ($fields, $seed) {
        $moved = $l['courseId'] !== $fields['courseId'] || $l['week'] !== $fields['week'];
        if ($moved) {
            $fields['order'] = next_order(array_merge($seed, $list), $fields['courseId'], $fields['week']);
        }
        return array_merge($l, $fields);
    });
}

// Tar bort uppladdade föreläsningar och deras video och miniatyr
function delete_uploaded_lectures(callable $match): array
{
    content();
    $removed = remove_items(UPLOADS_FILE, $match);
    array_walk($removed, 'delete_media');
    return $removed;
}

// Bara filer i uploads/ tas bort. basename() gör att en sökväg i datan aldrig
// kan peka utanför mappen.
function delete_media(array $lecture): void
{
    foreach (['media', 'thumb'] as $key) {
        $file = (string) ($lecture[$key] ?? '');
        if (str_starts_with($file, 'uploads/')) {
            @unlink(UPLOAD_DIR . '/' . basename($file));
        }
    }
}

// Skapar en ny kurs, alltså en ny spellista. Den är tom tills läraren laddar upp föreläsningar.
function add_course(array $course): array
{
    content();
    return append_to_list(COURSES_FILE, fn() => ['id' => 'c' . bin2hex(random_bytes(4))] + $course);
}

function update_course(string $id, array $fields): ?array
{
    content();
    return update_item(COURSES_FILE, $id, fn(array $c) => array_merge($c, $fields));
}

// Tar bort en kurs som en lärare har skapat, och alla föreläsningar i den
function delete_course(string $id): int
{
    $lectures = delete_uploaded_lectures(fn($l) => $l['courseId'] === $id);
    remove_items(COURSES_FILE, fn($c) => $c['id'] === $id);
    return count($lectures);
}

// Kapitel som text, en rad per kapitel: "0:00 Introduktion" eller "1:02:30 Avslutning".
// Tomma rader hoppas över. Svarar null om någon rad har fel form.
function parse_chapters(string $text): ?array
{
    $chapters = [];
    foreach (preg_split('/\R/', $text) as $line) {
        $line = trim($line);
        if ($line === '') {
            continue;
        }
        if (!preg_match('/^(?:(\d+):)?(\d{1,2}):(\d{2})\s+(.+)$/u', $line, $m) || (int) $m[3] > 59) {
            return null;
        }
        $t = ((int) $m[1]) * 3600 + ((int) $m[2]) * 60 + (int) $m[3];
        $chapters[] = ['t' => $t, 'title' => cut(trim($m[4]), 100)];
    }
    usort($chapters, fn($a, $b) => $a['t'] <=> $b['t']);
    return array_slice($chapters, 0, 100);
}

// Kontrollerar uppgifterna om en föreläsning, vid uppladdning och vid ändring
function lecture_fields(array $in): array
{
    $title = trim((string) ($in['title'] ?? ''));
    $courseId = (string) ($in['courseId'] ?? '');
    $week = (int) ($in['week'] ?? 0);
    $status = $in['status'] ?? 'utkast';
    $chapters = parse_chapters((string) ($in['chapters'] ?? ''));
    $fields = array_filter([
        'title' => $title === '' ? 'Ange en titel' : null,
        'courseId' => find_course($courseId) ? null : 'Kursen finns inte',
        'week' => $week >= 1 && $week <= 20 ? null : 'Veckan ska vara 1–20',
        'status' => in_array($status, ['publicerad', 'utkast'], true) ? null : 'Ogiltig synlighet',
        'chapters' => $chapters === null ? 'Skriv ett kapitel per rad, till exempel 0:00 Introduktion' : null,
    ]);
    if ($fields) {
        send_json(['error' => 'Uppgifterna är ofullständiga', 'code' => 'invalid', 'fields' => $fields], 422);
    }
    return [
        'courseId' => $courseId,
        'week' => $week,
        'status' => $status,
        'title' => cut($title, 200),
        'short' => cut($title, 40),
        'description' => cut(trim((string) ($in['description'] ?? '')), 2000),
        'chapters' => $chapters,
    ];
}

// Kontrollerar uppgifterna om en kurs. Kurskoden måste vara unik, så att kurserna
// går att skilja åt i listor och i uppladdningsformuläret. Vid ändring jämförs
// inte kursen med sig själv ($exceptId).
function course_fields(array $in, ?string $exceptId = null): array
{
    $name = trim((string) ($in['name'] ?? ''));
    $code = trim((string) ($in['code'] ?? ''));
    $color = (string) ($in['color'] ?? '');
    $taken = array_filter(content()['courses'], fn($c) => $c['id'] !== $exceptId && strcasecmp($c['code'], $code) === 0);
    $fields = array_filter([
        'name' => $name === '' ? 'Ange kursens namn' : null,
        'code' => $code === '' ? 'Ange kurskoden' : ($taken ? 'Kurskoden används redan' : null),
        'color' => preg_match('/^#[0-9a-f]{6}$/i', $color) ? null : 'Färgen ska vara en hexkod som #3b5bdb',
    ]);
    if ($fields) {
        send_json(['error' => 'Uppgifterna är ofullständiga', 'code' => 'invalid', 'fields' => $fields], 422);
    }
    return [
        'code' => cut($code, 20),
        'color' => strtolower($color),
        'name' => cut($name, 100),
        'description' => cut(trim((string) ($in['description'] ?? '')), 1000),
    ];
}

// Anropets metod. Apache på cgi.arcada.fi (Debians inställning för användarnas
// mappar) tillåter bara GET, POST och OPTIONS och svarar själv 403 på PUT och
// DELETE. Klienten skickar därför PUT och DELETE som POST med huvudet
// X-HTTP-Method-Override. Ett eget huvud kan inte skickas från ett formulär på
// en annan webbplats, och fetch från en annan webbplats kräver CORS, som API:t
// inte tillåter. Skyddet mot CSRF blir alltså detsamma som för PUT och DELETE.
// Riktiga PUT- och DELETE-anrop fungerar fortfarande där servern tillåter dem.
function request_method(): string
{
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $override = strtoupper(trim((string) ($_SERVER['HTTP_X_HTTP_METHOD_OVERRIDE'] ?? '')));
    if ($method === 'POST' && in_array($override, ['PUT', 'DELETE'], true)) {
        return $override;
    }
    return $method;
}

// Avbryter anropet med 403 om användaren inte är lärare
function require_teacher(string $message): void
{
    if (!teacher_allowed()) {
        send_json(['error' => $message, 'code' => 'forbidden'], 403);
    }
}

function find_course(string $id): ?array
{
    foreach (content()['courses'] as $c) {
        if ($c['id'] === $id) {
            return $c;
        }
    }
    return null;
}

function json_input(): array
{
    $data = json_decode((string) file_get_contents('php://input'), true);
    return is_array($data) ? $data : [];
}

function lang(): string
{
    $lang = $_GET['lang'] ?? 'sv';
    return in_array($lang, LANGS, true) ? $lang : 'sv';
}

// Väljer rätt språkversion, med svenska som reserv om översättning saknas
function tr($field, string $lang)
{
    if (!is_array($field)) {
        return $field;
    }
    return $field[$lang] ?? $field['sv'] ?? null;
}

// Testdatans videor och miniatyrer ligger i testdata/media/, och uppladdade videor i uploads/.
// Sökvägen räknas ut från var API:t ligger, så att samma kod fungerar lokalt
// och i en undermapp på skolans server.
function media_url(string $file): string
{
    $base = rtrim(dirname(dirname($_SERVER['SCRIPT_NAME'])), '/\\');
    if (str_starts_with($file, 'uploads/')) {
        return $base . '/uploads/' . rawurlencode(substr($file, 8));
    }
    return $base . '/testdata/media/' . rawurlencode($file);
}

function teacher_name(string $id): string
{
    foreach (content()['teachers'] as $t) {
        if ($t['id'] === $id) {
            return $t['name'];
        }
    }
    return '';
}

// Lärarna, med användarnamnen från Arcadas inloggning. På cgi.arcada.fi loggar
// användaren in innan sidan går att nå, och Apache ger PHP användarnamnet i
// REMOTE_USER. Listan är en demo enligt handledarens förslag. Den riktiga
// backenden kan i stället läsa rollen från en katalogtjänst.
const TEACHERS = ['bistromd', 'roosmaxm', 'welandfr', 'karlssoj'];

// Den inloggade användarens namn, eller null utan inloggning. Ett namn i formen
// namn@domän eller DOMÄN\namn kortas till själva användarnamnet.
function current_user(): ?string
{
    $user = (string) ($_SERVER['REMOTE_USER'] ?? $_SERVER['REDIRECT_REMOTE_USER'] ?? '');
    $user = strtolower(preg_replace(['/@.*$/', '/^.*\\\\/'], '', $user));
    return $user === '' ? null : $user;
}

// Attribut där inloggningen kan skicka användarens namn. Vilka som finns beror på
// hur Apache är inställt (Shibboleth, mod_auth_mellon eller mod_auth_openidc).
// HTTP_-variabler läses aldrig, eftersom webbläsaren själv kan sätta dem.
const DISPLAY_NAME_KEYS = ['displayName', 'MELLON_displayName', 'MELLON_displayname', 'OIDC_CLAIM_name', 'cn', 'MELLON_cn'];
const NAME_PART_KEYS = [['givenName', 'sn'], ['MELLON_givenName', 'MELLON_sn'], ['OIDC_CLAIM_given_name', 'OIDC_CLAIM_family_name']];

function server_value(string $key): string
{
    return trim((string) ($_SERVER[$key] ?? $_SERVER["REDIRECT_$key"] ?? ''));
}

// Namnet som visas för den inloggade användaren: visningsnamnet från inloggningen
// om servern skickar ett, annars förnamn och efternamn, annars användarnamnet.
// Lokalt finns ingen inloggning, och då används ett fast namn.
function current_user_name(): string
{
    foreach (DISPLAY_NAME_KEYS as $key) {
        if (server_value($key) !== '') {
            return cut(server_value($key), 100);
        }
    }
    foreach (NAME_PART_KEYS as [$given, $family]) {
        $name = trim(server_value($given) . ' ' . server_value($family));
        if ($name !== '') {
            return cut($name, 100);
        }
    }
    return current_user() ?? 'Local developer';
}

// Bara lärare får ladda upp, skapa kurser och se utkast. Utan inloggning räknas
// bara PHP:s inbyggda utvecklingsserver som lärare, så att allt går att prova
// lokalt. På en riktig webbserver är PHP_SAPI aldrig cli-server.
function teacher_allowed(): bool
{
    $user = current_user();
    if ($user !== null) {
        return in_array($user, TEACHERS, true);
    }
    // Lokalt är alla lärare, utom när servern startas med ARCADATUBE_ROLL=student. Mätningarna
    // (tools/matning-cwv.mjs) gäller studentvyn, som inte hämtar utkast.
    return PHP_SAPI === 'cli-server' && getenv('ARCADATUBE_ROLL') !== 'student';
}

// Lärarvyn ber om utkast med ?utkast=1; alla andra får bara det som är publicerat eller kommande
function wants_drafts(): bool
{
    return isset($_GET['utkast']) && teacher_allowed();
}

// Kursens spellista: publicerade och kommande föreläsningar i ordning.
// Utkast skickas bara ut till läraren.
function playlist(string $courseId, string $lang, bool $drafts = false): array
{
    $items = array_filter(content()['lectures'], fn($l) => $l['courseId'] === $courseId && ($drafts || $l['status'] !== 'utkast'));
    usort($items, fn($a, $b) => [$a['week'], $a['order']] <=> [$b['week'], $b['order']]);
    return array_values(array_map(fn($l) => [
        'id' => $l['id'],
        'week' => $l['week'],
        'status' => $l['status'],
        'title' => tr($l['title'], $lang),
        'short' => tr($l['short'], $lang),
        'description' => tr($l['description'] ?? '', $lang),
        'duration' => $l['duration'] ?? null,
        // Kapitlen med starttid i sekunder. Raderna är transkriptionen, som textningen
        // byggs av; de är på föreläsningens språk (svenska) och översätts inte.
        'chapters' => array_map(fn($c) => [
            't' => (int) $c['t'],
            'title' => tr($c['title'], $lang),
            'lines' => $c['lines'] ?? [],
        ], $l['chapters'] ?? []),
        // Den som laddade upp föreläsningen, enligt inloggningen. Testdatan saknar
        // fältet, och då visar appen kursens lärare.
        'uploader' => $l['uploader'] ?? null,
        // Uppladdade föreläsningar går att ändra och ta bort, testdatan inte
        'editable' => !empty($l['editable']),
        'src' => isset($l['media']) ? media_url($l['media']) : null,
        // Videons första bild som JPEG. Kommande föreläsningar saknar video och därmed miniatyr.
        'thumbnail' => isset($l['thumb']) ? media_url($l['thumb']) : null,
        // De genererade demovideorna har bara bild och inget ljudspår. Uppladdade
        // videor och den riktiga backendens videor saknar fältet.
        'demo' => isset($l['media']) && !str_starts_with($l['media'], 'uploads/'),
    ], $items));
}

function course_summary(array $c, string $lang): array
{
    return [
        'id' => $c['id'],
        'code' => $c['code'],
        'color' => $c['color'],
        'name' => tr($c['name'], $lang),
        'description' => tr($c['description'], $lang),
        // Testdatans kurser pekar på en lärare; kurser som lärare skapar har namnet direkt
        'teacher' => $c['teacher'] ?? teacher_name($c['teacherId']),
        'editable' => !empty($c['editable']),
    ];
}

// Kortar en text till högst $max tecken utan att dela ett tecken i två
function cut(string $text, int $max): string
{
    return preg_match('/^.{0,' . $max . '}/us', $text, $m) ? $m[0] : '';
}

// ---------- Användarens egen data (api/userdata.php) ----------
//
// Tittarhistorik (position i sekunder per föreläsning), sparade föreläsningar och
// prenumerationer på kurser. De sparas per användare i data/users/<namn>.json, så att
// de följer med mellan enheter. Mappen skyddas av data/.htaccess som de andra filerna.

const USERS_DIR = __DIR__ . '/data/users';
const USER_LIMITS = ['progress' => 1000, 'history' => 30, 'saved' => 500, 'subscriptions' => 200];

// Vem datan hör till: användarnamnet från inloggningen. Lokalt, på PHP:s
// utvecklingsserver utan inloggning, sparas den under "local".
function data_user(): ?string
{
    $user = current_user();
    if ($user === null && PHP_SAPI === 'cli-server') {
        return 'local';
    }
    return $user;
}

// Filnamnet innehåller bara a–z, 0–9, _ och -, så att ett användarnamn aldrig kan peka utanför mappen
function user_file(string $user): string
{
    return USERS_DIR . '/' . preg_replace('/[^a-z0-9_-]/', '_', strtolower($user)) . '.json';
}

// Ett id är en bokstav följd av bokstäver, siffror, _ eller -, som v2, x4d6ec16b och c1.
// Kravet på en bokstav först gör att PHP aldrig gör om id:t till en heltalsnyckel.
function valid_data_id($id): bool
{
    return is_string($id) && preg_match('/^[A-Za-z][A-Za-z0-9_-]{0,63}$/', $id) === 1;
}

// Gör om det som lästs från filen till rätt form och kastar sådant som inte hör dit
function normalize_user_data($data): array
{
    $data = is_array($data) ? $data : [];
    $out = ['progress' => [], 'history' => [], 'saved' => [], 'subscriptions' => []];
    foreach ((array) ($data['progress'] ?? []) as $id => $seconds) {
        if (valid_data_id((string) $id) && is_numeric($seconds)) {
            $out['progress'][(string) $id] = (int) $seconds;
        }
    }
    foreach (['history', 'saved', 'subscriptions'] as $key) {
        $out[$key] = array_values(array_unique(array_filter((array) ($data[$key] ?? []), 'valid_data_id')));
    }
    return $out;
}

// Svaret och filens innehåll: progress blir alltid ett JSON-objekt, också när det är tomt
function user_data_json(array $data): array
{
    return ['progress' => (object) $data['progress']] + $data;
}

function read_user_data(string $user): array
{
    $file = user_file($user);
    if (!is_file($file)) {
        return normalize_user_data([]);
    }
    $fp = fopen($file, 'r');
    flock($fp, LOCK_SH);
    $data = json_decode((string) stream_get_contents($fp), true);
    flock($fp, LOCK_UN);
    fclose($fp);
    return normalize_user_data($data);
}

// Kontrollerar ändringarna i ett anrop:
//   { "progress": { "v2": 1140 }, "saved": { "v2": true }, "subscriptions": { "c1": false } }
// Svarar 422 om något inte stämmer, så att inget sparas till hälften.
function user_changes(array $in): array
{
    $keys = ['progress', 'saved', 'subscriptions'];
    $invalid = fn(string $why) => send_json(['error' => 'Ogiltiga ändringar: ' . $why, 'code' => 'invalid'], 422);
    if (array_diff(array_keys($in), $keys)) {
        $invalid('okänd nyckel');
    }
    $out = [];
    $count = 0;
    foreach ($keys as $key) {
        if (!isset($in[$key])) {
            continue;
        }
        if (!is_array($in[$key])) {
            $invalid($key);
        }
        foreach ($in[$key] as $id => $value) {
            $id = (string) $id;
            if (!valid_data_id($id)) {
                $invalid('id');
            }
            if ($key === 'progress') {
                if (!is_int($value) && !is_float($value) || $value < 0 || $value > 360000) {
                    $invalid('position');
                }
                $value = (int) round($value);
            } elseif (!is_bool($value)) {
                $invalid($key);
            }
            $out[$key][$id] = $value;
            $count++;
        }
    }
    if ($count === 0 || $count > 500) {
        $invalid('antal');
    }
    return $out;
}

// Samma regler som i appen (storage.js): en ny position flyttar föreläsningen först i
// historiken, en sparad föreläsning hamnar först och en ny prenumeration sist.
function apply_user_changes(array $data, array $changes): array
{
    foreach ($changes['progress'] ?? [] as $id => $seconds) {
        unset($data['progress'][$id]);
        $data['progress'][$id] = $seconds; // sist, så att de äldsta försvinner först när gränsen nås
        $data['history'] = array_merge([$id], array_values(array_diff($data['history'], [$id])));
    }
    foreach ($changes['saved'] ?? [] as $id => $on) {
        $rest = array_values(array_diff($data['saved'], [$id]));
        $data['saved'] = $on ? array_merge([$id], $rest) : $rest;
    }
    foreach ($changes['subscriptions'] ?? [] as $id => $on) {
        if ($on && !in_array($id, $data['subscriptions'], true)) {
            $data['subscriptions'][] = $id;
        } elseif (!$on) {
            $data['subscriptions'] = array_values(array_diff($data['subscriptions'], [$id]));
        }
    }
    $data['progress'] = array_slice($data['progress'], -USER_LIMITS['progress'], null, true);
    foreach (['history', 'saved'] as $key) {
        $data[$key] = array_slice($data[$key], 0, USER_LIMITS[$key]);
    }
    $data['subscriptions'] = array_slice($data['subscriptions'], -USER_LIMITS['subscriptions']);
    return $data;
}

// Ändrar en användares data under ett exklusivt lås, som update_list() gör med listorna
function update_user_data(string $user, callable $change): array
{
    if (!is_dir(USERS_DIR) && !@mkdir(USERS_DIR)) {
        send_json(['error' => 'Servern kan inte skapa api/data/users', 'code' => 'save'], 500);
    }
    $fp = @fopen(user_file($user), 'c+');
    if (!$fp) {
        send_json(['error' => 'Servern kan inte spara i api/data/users', 'code' => 'save'], 500);
    }
    flock($fp, LOCK_EX);
    $old = (string) stream_get_contents($fp);
    $data = $change(normalize_user_data(json_decode($old, true)));
    $saved = write_all($fp, json_encode(user_data_json($data), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    if (!$saved) {
        write_all($fp, $old);
    }
    flock($fp, LOCK_UN);
    fclose($fp);
    if (!$saved) {
        send_json(['error' => 'Servern kunde inte spara api/data/users', 'code' => 'save'], 500);
    }
    return $data;
}

function send_json($data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
