<?php
/**
 * Uppladdning av videor i bitar (referensimplementation).
 *
 * Visar hur frontend och backend kommunicerar när en lärare laddar upp en
 * föreläsning. Den riktiga backenden byggs av en annan utvecklare och ska
 * följa samma kontrakt, se docs/uppladdning.md.
 *
 *   POST   upload.php                  JSON med fil, föreläsning och miniatyr → { id, chunkSize, received }
 *   GET    upload.php?id=…             hur mycket som har kommit    → { id, size, received, chunkSize }
 *   POST   upload.php?id=…&offset=N    nästa bit som rå data         → { received } eller { received, done, lecture }
 *   DELETE upload.php?id=…             avbryter och tar bort det som har kommit
 *
 * Varje bit är mindre än serverns post_max_size, så filer på flera GB går
 * igenom utan att PHP:s inställningar behöver ändras. En avbruten uppladdning
 * fortsätter från det antal byte som servern redan har tagit emot.
 */
require __DIR__ . '/lib.php';

const MAX_UPLOAD_BYTES = 8 * 1024 ** 3;   // 8 GB
const MAX_CHUNK_BYTES = 8 * 1024 ** 2;    // 8 MB, sänks om post_max_size är lägre
const FORMATS = ['mp4', 'webm'];          // format som webbläsare spelar utan omkodning
const STALE_AFTER = 24 * 3600;            // ofullständiga uppladdningar städas bort efter ett dygn
const MAX_THUMB_BYTES = 1024 ** 2;        // 1 MB, miniatyren är en JPEG på högst 640 px bredd
const THUMB_PREFIX = 'data:image/jpeg;base64,';
const TMP_DIR = __DIR__ . '/data/tmp';

// Bara lärare får ladda upp; regeln finns i lib.php (teacher_allowed)
if (!teacher_allowed()) {
    send_json(['error' => 'Bara lärare får ladda upp', 'code' => 'forbidden'], 403);
}

$id = $_GET['id'] ?? null;
if ($id !== null && !preg_match('/^[a-f0-9]{32}$/', $id)) {
    send_json(['error' => 'Ogiltigt id', 'code' => 'id'], 400);
}

// DELETE kan komma som POST med X-HTTP-Method-Override (se request_method() i lib.php)
$method = request_method();
match (true) {
    $method === 'POST' && $id === null => start_upload(),
    $method === 'POST' => receive_chunk($id),
    $method === 'GET' && $id !== null => upload_status($id),
    $method === 'DELETE' && $id !== null => cancel_upload($id),
    default => send_json(['error' => 'Metoden stöds inte', 'code' => 'method'], 405),
};

/* ---------- Steg 1: starta ---------- */

function start_upload(): void
{
    $in = json_input();
    $size = (int) ($in['size'] ?? 0);
    $ext = strtolower(pathinfo((string) ($in['fileName'] ?? ''), PATHINFO_EXTENSION));
    if (!in_array($ext, FORMATS, true)) {
        send_json(['error' => 'Bara MP4 och WebM tas emot', 'code' => 'type'], 415);
    }
    if ($size <= 0) {
        send_json(['error' => 'Filen är tom', 'code' => 'empty'], 400);
    }
    if ($size > MAX_UPLOAD_BYTES) {
        send_json(['error' => 'Filen är för stor', 'code' => 'tooLarge', 'max' => MAX_UPLOAD_BYTES], 413);
    }
    // Uppgifterna kontrolleras innan uppladdningen börjar, inte efter flera GB
    $lecture = lecture_from_input($in);
    $thumbnail = thumbnail_from_input($in);

    ensure_dir(TMP_DIR);
    clean_stale();
    $free = function_exists('disk_free_space') ? @disk_free_space(TMP_DIR) : false;
    if ($free !== false && $free < $size + 50 * 1024 ** 2) {
        send_json(['error' => 'Servern har inte plats för filen', 'code' => 'space'], 507);
    }

    $id = bin2hex(random_bytes(16));
    // Kontrolleras här, eftersom en server utan skrivrätt annars svarar 201 och
    // först nästa anrop märker att uppladdningen saknas (404)
    $saved = @file_put_contents(TMP_DIR . "/$id.json", json_encode(['size' => $size, 'ext' => $ext, 'lecture' => $lecture])) !== false
        && ($thumbnail === null || @file_put_contents(TMP_DIR . "/$id.jpg", $thumbnail) !== false)
        && @touch(TMP_DIR . "/$id.part");
    if (!$saved) {
        discard($id);
        send_json(['error' => 'Servern kan inte spara filer i api/data/tmp', 'code' => 'save'], 500);
    }
    send_json(['id' => $id, 'chunkSize' => chunk_size(), 'received' => 0], 201);
}

// Samma kontroll av uppgifterna som när föreläsningen ändras (lecture_fields i lib.php)
function lecture_from_input(array $in): array
{
    $duration = (int) round((float) ($in['duration'] ?? 0));
    return lecture_fields($in) + [
        'duration' => $duration > 0 ? $duration : null,
        // Från inloggningen, inte från formuläret, så att namnet inte går att ange fritt
        'uploadedBy' => current_user(),
        'uploader' => current_user_name(),
    ];
}

// Miniatyren är videons första bild. Servern kodar inte om video och har inget
// ffmpeg, så webbläsaren tar fram bilden och skickar den som en data-URL med
// JPEG. Den är valfri: saknas den visar appen kursens färg i stället.
function thumbnail_from_input(array $in): ?string
{
    $value = (string) ($in['thumbnail'] ?? '');
    if ($value === '') {
        return null;
    }
    $data = str_starts_with($value, THUMB_PREFIX) ? substr($value, strlen(THUMB_PREFIX)) : '';
    $bytes = strlen($data) <= MAX_THUMB_BYTES * 4 / 3 + 4 ? base64_decode($data, true) : false;
    if (!$bytes || strlen($bytes) > MAX_THUMB_BYTES || !str_starts_with($bytes, "\xFF\xD8\xFF")) {
        send_json(['error' => 'Miniatyren är inte en JPEG-bild', 'code' => 'invalid', 'fields' => ['thumbnail' => 'Ogiltig miniatyr']], 422);
    }
    return $bytes;
}

/* ---------- Steg 2: ta emot bitar ---------- */

function receive_chunk(string $id): void
{
    $state = read_state($id);
    $offset = (int) ($_GET['offset'] ?? -1);
    $part = TMP_DIR . "/$id.part";

    // Låset gör att två anrop för samma uppladdning inte kan skriva samtidigt
    $fp = fopen($part, 'ab');
    flock($fp, LOCK_EX);
    clearstatcache(true, $part);
    $received = filesize($part);
    if ($offset !== $received) {
        unlock_and_close($fp);
        send_json(['error' => 'Fel position i filen', 'code' => 'offset', 'received' => $received], 409);
    }

    // Läser högst en byte mer än tillåtet, för att kunna upptäcka för stora bitar
    $in = fopen('php://input', 'rb');
    $written = stream_copy_to_stream($in, $fp, chunk_size() + 1);
    fclose($in);
    $problem = match (true) {
        $written === 0 || $written === false => ['Biten var tom', 'empty', 400],
        $written > chunk_size() => ['Biten är för stor', 'chunkTooLarge', 413],
        $received + $written > $state['size'] => ['Mer data än filens storlek', 'tooMuch', 400],
        default => null,
    };
    if ($problem) {
        ftruncate($fp, $received);
        unlock_and_close($fp);
        send_json(['error' => $problem[0], 'code' => $problem[1], 'received' => $received], $problem[2]);
    }
    fflush($fp);
    unlock_and_close($fp);
    $received += $written;

    if ($received < $state['size']) {
        send_json(['received' => $received]);
    }
    finish_upload($id, $state);
}

/* ---------- Steg 3: avsluta ---------- */

function finish_upload(string $id, array $state): void
{
    $part = TMP_DIR . "/$id.part";
    if (!looks_like_video($part, $state['ext'])) {
        discard($id);
        send_json(['error' => 'Filen är inte en MP4- eller WebM-video', 'code' => 'type'], 415);
    }
    // Slumpat namn och fast filändelse: en uppladdad fil kan aldrig köras som kod
    ensure_dir(UPLOAD_DIR);
    $base = bin2hex(random_bytes(12));
    $name = "$base.{$state['ext']}";
    if (!rename($part, UPLOAD_DIR . "/$name")) {
        send_json(['error' => 'Filen kunde inte sparas', 'code' => 'save'], 500);
    }
    $files = ['media' => "uploads/$name"];
    // Miniatyren får samma slumpade namn som videon, med ändelsen .jpg
    if (is_file(TMP_DIR . "/$id.jpg") && rename(TMP_DIR . "/$id.jpg", UPLOAD_DIR . "/$base.jpg")) {
        $files['thumb'] = "uploads/$base.jpg";
    }
    $lecture = add_uploaded_lecture($state['lecture'] + $files);
    @unlink(TMP_DIR . "/$id.json");
    send_json([
        'received' => $state['size'],
        'done' => true,
        'lecture' => ['id' => $lecture['id'], 'courseId' => $lecture['courseId'], 'status' => $lecture['status']],
    ]);
}

// Kontrollerar filens första byte i stället för att lita på filändelsen
function looks_like_video(string $path, string $ext): bool
{
    $head = (string) file_get_contents($path, false, null, 0, 12);
    return $ext === 'mp4'
        ? substr($head, 4, 4) === 'ftyp'
        : str_starts_with($head, "\x1A\x45\xDF\xA3");
}

/* ---------- Status och avbrott ---------- */

function upload_status(string $id): void
{
    $state = read_state($id);
    clearstatcache(true, TMP_DIR . "/$id.part");
    send_json([
        'id' => $id,
        'size' => $state['size'],
        'received' => filesize(TMP_DIR . "/$id.part"),
        'chunkSize' => chunk_size(),
    ]);
}

function cancel_upload(string $id): void
{
    discard($id);
    send_json(['deleted' => true]);
}

/* ---------- Hjälpfunktioner ---------- */

function read_state(string $id): array
{
    $file = TMP_DIR . "/$id.json";
    $state = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
    if (!$state) {
        send_json(['error' => 'Uppladdningen finns inte eller har gått ut', 'code' => 'unknown'], 404);
    }
    return $state;
}

function discard(string $id): void
{
    @unlink(TMP_DIR . "/$id.part");
    @unlink(TMP_DIR . "/$id.json");
    @unlink(TMP_DIR . "/$id.jpg");
}

// Tar bort uppladdningar som inte har fått någon ny bit på ett dygn
function clean_stale(): void
{
    foreach (glob(TMP_DIR . '/*.json') ?: [] as $file) {
        $id = basename($file, '.json');
        $touched = max(filemtime($file), @filemtime(TMP_DIR . "/$id.part") ?: 0);
        if ($touched < time() - STALE_AFTER) {
            discard($id);
        }
    }
}

// Bitarna hålls under post_max_size, annars kastar PHP bort hela anropet
function chunk_size(): int
{
    $limit = ini_bytes((string) ini_get('post_max_size'));
    return $limit > 0 ? min(MAX_CHUNK_BYTES, intdiv($limit * 9, 10)) : MAX_CHUNK_BYTES;
}

function ini_bytes(string $value): int
{
    $n = (int) $value;
    return match (strtolower(substr(trim($value), -1))) {
        'g' => $n * 1024 ** 3,
        'm' => $n * 1024 ** 2,
        'k' => $n * 1024,
        default => $n,
    };
}

function ensure_dir(string $dir): void
{
    if (!is_dir($dir) && !mkdir($dir, 0775, true)) {
        send_json(['error' => 'Servern kan inte skapa mappen för uppladdningar', 'code' => 'save'], 500);
    }
}

function unlock_and_close($fp): void
{
    flock($fp, LOCK_UN);
    fclose($fp);
}
