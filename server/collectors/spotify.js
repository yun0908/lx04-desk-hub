const { execFile } = require('child_process');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config');

const LYRICS_CACHE_DIR = path.join(DATA_DIR, 'lyrics-cache');
const lyricsMemoryCache = new Map();
const pendingLyricsFetches = new Set();

function ensureLyricsDir() {
  if (!fs.existsSync(LYRICS_CACHE_DIR)) {
    fs.mkdirSync(LYRICS_CACHE_DIR, { recursive: true });
  }
}

function execAsync(cmd, args, timeout = 1800) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout.trim());
    });
  });
}

async function getSpotifyMac() {
  const script = `
    if application "Spotify" is running then
      tell application "Spotify"
        set pState to player state as string
        if pState is "stopped" then
          return "STOPPED"
        end if
        set tName to name of current track
        set tArtist to artist of current track
        set tAlbum to album of current track
        set tArt to artwork url of current track
        set tDur to duration of current track
        set tPos to player position
        return pState & "|||" & tName & "|||" & tArtist & "|||" & tAlbum & "|||" & tArt & "|||" & tDur & "|||" & tPos
      end tell
    else
      return "NOT_RUNNING"
    end if
  `;
  const out = await execAsync('osascript', ['-e', script], 1800);
  if (!out || out === 'NOT_RUNNING' || out === 'STOPPED') {
    return { running: out === 'STOPPED', playing: false };
  }
  const parts = out.split('|||');
  if (parts.length < 7) return { running: true, playing: false };
  const [pState, title, artist, album, artworkUrl, durMsStr, posSecStr] = parts;
  const durationSec = Math.round((Number(durMsStr) || 0) / 1000);
  const positionSec = Number(posSecStr) || 0;
  return {
    running: true,
    playing: pState === 'playing',
    state: pState,
    title: title || '',
    artist: artist || '',
    album: album || '',
    artworkUrl: artworkUrl || '',
    durationSec,
    positionSec
  };
}

async function getSpotifyWindows() {
  // Uses Windows SMTC (GlobalSystemMediaTransportControlsSessionManager) - zero OAuth required
  const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
Function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$sessions = $mgr.GetSessions()
$target = $null
foreach ($s in $sessions) {
  if ($s.SourceAppUserModelId -like '*Spotify*') { $target = $s; break }
}
if (-not $target) { $target = $mgr.GetCurrentSession() }
if (-not $target) { Write-Output '{"running":false,"playing":false}'; exit 0 }
$props = Await ($target.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
$info = $target.GetPlaybackInfo()
$tl = $target.GetTimelineProperties()
$status = $info.PlaybackStatus.ToString()
$obj = @{
  running = $true
  playing = ($status -eq 'Playing')
  state = $status.ToLower()
  title = $props.Title
  artist = $props.Artist
  album = $props.AlbumTitle
  artworkUrl = ''
  durationSec = [math]::Round($tl.EndTime.TotalSeconds)
  positionSec = [math]::Round($tl.Position.TotalSeconds, 1)
}
$obj | ConvertTo-Json -Compress
`;
  const out = await execAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
    3500
  );
  if (!out) return { running: false, playing: false };
  return JSON.parse(out);
}

async function controlSpotify(action) {
  if (process.platform === 'darwin') {
    const map = {
      playpause: 'playpause',
      next: 'next track',
      prev: 'previous track'
    };
    const cmd = map[action];
    if (!cmd) return false;
    await execAsync('osascript', ['-e', `tell application "Spotify" to ${cmd}`], 1500);
    return true;
  }
  if (process.platform === 'win32') {
    const keyMap = {
      playpause: '0xB3',
      next: '0xB0',
      prev: '0xB1'
    };
    const vk = keyMap[action];
    if (!vk) return false;
    const ps = `
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class MediaKey { [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, int dwExtraInfo); }'
[MediaKey]::keybd_event(${vk}, 0, 0, 0)
[MediaKey]::keybd_event(${vk}, 0, 2, 0)
`;
    await execAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], 2000);
    return true;
  }
  return false;
}

function parseLrc(lrcText) {
  if (!lrcText) return [];
  const lines = lrcText.split('\n');
  const parsed = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const raw of lines) {
    let match;
    const timestamps = [];
    while ((match = regex.exec(raw)) !== null) {
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const msStr = match[3] || '0';
      const ms = parseInt(msStr.padEnd(3, '0'), 10);
      timestamps.push(min * 60 + sec + ms / 1000);
    }
    const text = raw.replace(regex, '').trim();
    if (!text) continue;
    for (const t of timestamps) {
      parsed.push({ time: Number(t.toFixed(2)), text });
    }
  }
  parsed.sort((a, b) => a.time - b.time);
  return parsed;
}

function makeTrackKey(title, artist) {
  return `${artist || ''} - ${title || ''}`
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '_')
    .slice(0, 80);
}

function httpsGetJson(url, headers) {
  return new Promise((resolve) => {
    const req = https.get(
      url,
      {
        timeout: 4500,
        headers: Object.assign(
          { 'User-Agent': 'lx04-desk-hub/1.0 (https://github.com/local/lx04-desk-hub)' },
          headers || {}
        )
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(data));
              return;
            } catch {
              // ignore
            }
          }
          resolve(null);
        });
      }
    );
    req.on('error', () => resolve(null));
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
  });
}

function cleanTrackTitle(title) {
  return (title || '')
    .replace(/\s*\([^)]*(remaster|feat|ft\.|live|version|ver\.|radio edit)[^)]*\)/gi, '')
    .replace(/\s*-\s*(remaster|single|live).*$/gi, '')
    .trim();
}

async function fetchNeteaseLyrics(title, artist) {
  const q = encodeURIComponent(`${title} ${artist || ''}`.trim());
  const search = await httpsGetJson(
    `https://music.163.com/api/search/get/web?s=${q}&type=1&limit=3`,
    { Referer: 'https://music.163.com/' }
  );
  const songs = search && search.result && Array.isArray(search.result.songs) ? search.result.songs : [];
  if (!songs.length) return null;

  const songId = songs[0].id;
  const lrcRes = await httpsGetJson(
    `https://music.163.com/api/song/lyric?id=${songId}&lv=1&kv=1&tv=-1`,
    { Referer: 'https://music.163.com/' }
  );
  const rawLrc = lrcRes && lrcRes.lrc && lrcRes.lrc.lyric ? lrcRes.lrc.lyric : '';
  const rawTLrc = lrcRes && lrcRes.tlyric && lrcRes.tlyric.lyric ? lrcRes.tlyric.lyric : '';
  if (!rawLrc) return null;
  const synced = parseLrc(rawLrc);
  if (synced.length > 0) {
    if (rawTLrc) {
      const tSynced = parseLrc(rawTLrc);
      for (const item of synced) {
        let best = null;
        let bestDiff = 0.6;
        for (const t of tSynced) {
          const diff = Math.abs(t.time - item.time);
          if (diff < bestDiff) {
            bestDiff = diff;
            best = t.text;
          }
        }
        if (best && best !== item.text) item.trans = best;
      }
    }
    return { synced, plain: [], instrumental: false, source: 'netease' };
  }
  const plain = rawLrc.split('\n').map((s) => s.trim()).filter(Boolean);
  return plain.length ? { synced: [], plain, instrumental: false, source: 'netease' } : null;
}

async function fetchLrclib(title, artist, album, durationSec) {
  const cleanTitle = cleanTrackTitle(title);

  // 1. Exact LRCLIB match
  const params = new URLSearchParams();
  if (cleanTitle) params.set('track_name', cleanTitle);
  if (artist) params.set('artist_name', artist);
  if (album) params.set('album_name', album);
  if (durationSec) params.set('duration', String(durationSec));

  const exact = await httpsGetJson(`https://lrclib.net/api/get?${params.toString()}`);
  if (exact && (exact.syncedLyrics || exact.plainLyrics)) {
    return {
      synced: parseLrc(exact.syncedLyrics || ''),
      plain: (exact.plainLyrics || '').split('\n').map((s) => s.trim()).filter(Boolean),
      instrumental: Boolean(exact.instrumental),
      source: 'lrclib'
    };
  }

  // 2. Fuzzy LRCLIB search (track + artist)
  const sp = new URLSearchParams();
  sp.set('q', `${cleanTitle} ${artist || ''}`.trim());
  const list = await httpsGetJson(`https://lrclib.net/api/search?${sp.toString()}`);
  if (Array.isArray(list) && list.length > 0) {
    const withSynced = list.find((item) => item && item.syncedLyrics);
    const best = withSynced || list[0];
    if (best && (best.syncedLyrics || best.plainLyrics)) {
      return {
        synced: parseLrc(best.syncedLyrics || ''),
        plain: (best.plainLyrics || '').split('\n').map((s) => s.trim()).filter(Boolean),
        instrumental: Boolean(best.instrumental),
        source: 'lrclib-search'
      };
    }
  }

  // 3. NetEase Cloud Music fallback (great for Chinese & indie tracks)
  const ne = await fetchNeteaseLyrics(cleanTitle, artist);
  if (ne) return ne;

  return { synced: [], plain: [], instrumental: false };
}

function getLyricsForTrack(title, artist, album, durationSec) {
  if (!title) return { synced: [], plain: [], loading: false };
  const key = makeTrackKey(title, artist);
  if (lyricsMemoryCache.has(key)) {
    return lyricsMemoryCache.get(key);
  }

  ensureLyricsDir();
  const filePath = path.join(LYRICS_CACHE_DIR, `${key}.json`);
  if (fs.existsSync(filePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      // Only trust disk cache if it actually has lyrics; otherwise retry with new sources
      if ((cached.synced && cached.synced.length > 0) || (cached.plain && cached.plain.length > 0)) {
        lyricsMemoryCache.set(key, cached);
        return cached;
      }
    } catch {
      // fall through
    }
  }

  if (!pendingLyricsFetches.has(key)) {
    pendingLyricsFetches.add(key);
    fetchLrclib(title, artist, album, durationSec)
      .then((res) => {
        const entry = Object.assign({ loading: false }, res);
        lyricsMemoryCache.set(key, entry);
        try {
          fs.writeFileSync(filePath, JSON.stringify(entry), 'utf8');
        } catch {
          // ignore cache write failure
        }
      })
      .finally(() => {
        pendingLyricsFetches.delete(key);
      });
  }

  return { synced: [], plain: [], loading: true };
}

async function collectSpotifyStatus() {
  try {
    let info;
    if (process.platform === 'darwin') {
      info = await getSpotifyMac();
    } else if (process.platform === 'win32') {
      info = await getSpotifyWindows();
    } else {
      info = { running: false, playing: false };
    }

    if (!info || !info.title) {
      return {
        running: Boolean(info && info.running),
        playing: false,
        title: '',
        artist: '',
        album: '',
        artworkUrl: '',
        durationSec: 0,
        positionSec: 0,
        lyrics: { synced: [], plain: [], loading: false }
      };
    }

    const lyrics = getLyricsForTrack(info.title, info.artist, info.album, info.durationSec);
    return Object.assign({}, info, { lyrics });
  } catch (err) {
    return {
      running: false,
      playing: false,
      title: '',
      artist: '',
      album: '',
      artworkUrl: '',
      durationSec: 0,
      positionSec: 0,
      error: err.message,
      lyrics: { synced: [], plain: [], loading: false }
    };
  }
}

module.exports = {
  collectSpotifyStatus,
  controlSpotify
};
