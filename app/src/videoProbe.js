/*
 * Läser en videofil i webbläsaren innan den laddas upp: längden ur filens
 * metadata och den första bilden som miniatyr. Servern kodar inte om video
 * och har inget ffmpeg, så miniatyren tas fram här och skickas med
 * uppladdningen (fältet thumbnail i upload.php).
 *
 * Returnerar { duration, thumbnail, cancel }. duration och thumbnail är
 * promises som ger null om webbläsaren inte kan läsa filen, till exempel
 * om den saknar stöd för videons kodning. Då visar appen kursens färg.
 */
const MAX_WIDTH = 640;
const QUALITY = 0.8;
const TIMEOUT = 15000;

export function probeVideo(file) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  let setDuration, setThumbnail, timer;
  const duration = new Promise(resolve => { setDuration = resolve; });
  const thumbnail = new Promise(resolve => { setThumbnail = resolve; });

  // Släpper filen och svarar null på det som inte hann bli klart
  const finish = () => {
    clearTimeout(timer);
    video.onloadedmetadata = video.onloadeddata = video.onerror = null;
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
    setDuration(null);
    setThumbnail(null);
  };

  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.onloadedmetadata = () => setDuration(Number.isFinite(video.duration) ? video.duration : null);
  // loadeddata: bilden på position 0, alltså den första bilden, är avkodad och kan ritas
  video.onloadeddata = () => { setThumbnail(drawFrame(video)); finish(); };
  video.onerror = finish;
  timer = setTimeout(finish, TIMEOUT);
  video.src = url;

  return { duration, thumbnail, cancel: finish };
}

// Ritar den aktuella bilden på en canvas och gör om den till en JPEG (data-URL)
function drawFrame(video) {
  const { videoWidth: width, videoHeight: height } = video;
  if (!width || !height) return null;
  const scale = Math.min(1, MAX_WIDTH / width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  try {
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', QUALITY);
  } catch {
    return null;
  }
}
