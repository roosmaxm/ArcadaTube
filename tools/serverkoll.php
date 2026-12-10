<?php
/**
 * Läser av serverns gränser och skrivrätter för uppladdning av stora videor.
 *
 * Lägg filen tillfälligt i projektets rotmapp på servern (bredvid dist/ och
 * api/), öppna den i webbläsaren och ta bort den efteråt, eftersom den visar
 * serverns inställningar. På Arcada körs PHP på cgi.arcada.fi och inte på
 * people.arcada.fi. Resultatet visar om PHP får skriva i mapparna som
 * uppladdningen behöver, hur stora bitar upload.php kan ta emot och om PHP
 * vet vem som är inloggad.
 */
header('Content-Type: text/plain; charset=utf-8');
header('Cache-Control: no-store');

function bytes(float $n): string
{
    foreach (['B', 'kB', 'MB', 'GB', 'TB'] as $unit) {
        if ($n < 1024) {
            return round($n, 1) . " $unit";
        }
        $n /= 1024;
    }
    return round($n, 1) . ' PB';
}

// Skapar och tar bort en testfil i just den mappen. (tempnam() går inte att
// använda, eftersom den tyst lägger filen i systemets tempmapp om mappen är skrivskyddad.)
function can_write(string $dir): string
{
    if (!is_dir($dir)) {
        return 'mappen finns inte' . (can_create($dir) ? ' (men kan skapas)' : ' och kan inte skapas');
    }
    $file = $dir . '/.serverkoll-' . bin2hex(random_bytes(4));
    $ok = @file_put_contents($file, 'x') === 1;
    @unlink($file);
    return $ok ? 'ja' : 'NEJ';
}

// Inte rekursivt: finns inte ens mappen ovanför ligger filen på fel ställe
function can_create(string $dir): bool
{
    $ok = @mkdir($dir, 0775);
    if ($ok) {
        @rmdir($dir);
    }
    return $ok;
}

function owner(string $path): string
{
    $uid = @fileowner($path);
    if ($uid === false) {
        return '?';
    }
    return function_exists('posix_getpwuid') ? (posix_getpwuid($uid)['name'] ?? (string) $uid) : (string) $uid;
}

// Listorna skrivs över, inte skapas, om de redan finns. Då räcker skrivrätt på själva filen.
function can_write_file(string $file): string
{
    if (!is_file($file)) {
        return 'filen finns inte (skapas om api/data/ är skrivbar)';
    }
    return is_writable($file) ? 'ja' : 'NEJ';
}

$root = __DIR__;
if (!is_dir("$root/api")) {
    echo "OBS: ingen mapp api/ här. Lägg filen i projektets rotmapp, bredvid dist/ och api/.\n\n";
} else {
    // Samma regel för lärare som API:t använder (lärarlistan i api/lib.php)
    require_once "$root/api/lib.php";
}
$runsAs = function_exists('posix_geteuid') && function_exists('posix_getpwuid')
    ? (posix_getpwuid(posix_geteuid())['name'] ?? (string) posix_geteuid())
    : (get_current_user() . ' (gissning)');
$free = function_exists('disk_free_space') ? @disk_free_space($root) : false;
$user = $_SERVER['REMOTE_USER'] ?? $_SERVER['REDIRECT_REMOTE_USER'] ?? $_SERVER['PHP_AUTH_USER'] ?? null;

$rows = [
    'PHP-version' => PHP_VERSION . (PHP_VERSION_ID >= 80000 ? '' : '  (API:t kräver PHP 8)'),
    'Webbserver' => $_SERVER['SERVER_SOFTWARE'] ?? 'okänd',
    'PHP körs som' => $runsAs,
    'Mappen ägs av' => owner($root),
    'open_basedir' => ini_get('open_basedir') ?: 'ingen begränsning',
    '',
    'Skrivrätt (behövs för uppladdning och nya kurser):',
    '  rotmappen' => can_write($root) . '  (här skapas uploads/)',
    '  uploads/' => can_write("$root/uploads") . '  (videorna och miniatyrerna)',
    '  api/data/' => can_write("$root/api/data") . '  (uploads.json och courses.json)',
    '  api/data/tmp/' => can_write("$root/api/data/tmp") . '  (bitarna under uppladdningen)',
    '  uploads.json' => can_write_file("$root/api/data/uploads.json") . '  (uppladdade föreläsningar)',
    '  courses.json' => can_write_file("$root/api/data/courses.json") . '  (kurser som lärare skapar)',
    '  uploads/.htaccess' => is_file("$root/uploads/.htaccess") ? 'finns' : 'SAKNAS (stoppar skript i uploads/)',
    ' ',
    'post_max_size' => ini_get('post_max_size') . '  (största anrop, styr bitarnas storlek)',
    'max_execution_time' => ini_get('max_execution_time') . ' s',
    'memory_limit' => ini_get('memory_limit'),
    'Ledigt utrymme' => $free !== false ? bytes($free) . '  (disken, inte nödvändigtvis din kvot)' : 'går inte att läsa',
    'Inloggad användare' => $user !== null ? "syns för PHP ($user)" : 'syns inte för PHP',
    'Lärare enligt API:t' => function_exists('teacher_allowed') ? (teacher_allowed() ? 'ja' : 'nej') . '  (lärarlistan i api/lib.php)' : 'okänt (api/lib.php saknas)',
    'Namn enligt API:t' => function_exists('current_user_name') ? current_user_name() . '  (sparas vid uppladdning och nya kurser)' : 'okänt (api/lib.php saknas)',
    // Bara namnen på variablerna, så att det syns om inloggningen skickar ett visningsnamn
    'Namnattribut' => implode(', ', preg_grep('/^(REDIRECT_)?(MELLON_|OIDC_CLAIM_|displayName$|givenName$|sn$|cn$|mail$)/i', array_keys($_SERVER))) ?: 'inga (bara användarnamnet)',
    'Avstängda funktioner' => ini_get('disable_functions') ?: 'inga',
];
foreach ($rows as $label => $value) {
    if (is_int($label)) {
        echo trim($value) === '' ? "\n" : "$value\n";
    } else {
        // Bokstäver i stället för byte, så att å, ä och ö inte förskjuter kolumnen
        echo $label, str_repeat(' ', max(1, 23 - preg_match_all('/./us', $label))), $value, "\n";
    }
}
echo "\nTa bort den här filen från servern när du har läst av värdena.\n";
