<?php
/**
 * GET api/me.php
 * Vem som är inloggad och om användaren är lärare: { user, name, teacher }.
 * name är namnet som sparas när användaren laddar upp eller skapar en kurs.
 * Appen visar lärarens vyer och rollväljaren bara när teacher är true. Servern
 * kontrollerar ändå rollen själv vid varje anrop som kräver lärare.
 */
require __DIR__ . '/lib.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    send_json(['error' => 'Metoden stöds inte', 'code' => 'method'], 405);
}

send_json(['user' => current_user(), 'name' => current_user_name(), 'teacher' => teacher_allowed()]);
