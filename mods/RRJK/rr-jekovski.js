/**
 * Lampa RR Mod — Jekovski
 * Version: 1.4.2
 *
 * Публичный плагин Radio Record для Lampa.
 * Добавь URL rr-jekovski.js в настройки → расширения — и готово.
 * С модулем NextGen RRJK: URL /rrjk.js — sync «Свои» на том же хосте.
 *
 * Фичи: официальный API RR (потоки/картинки/трек), жанры, Now Playing,
 * автостоп при видео, свои станции + экспорт/импорт/sync URL.
 *
 * https://github.com/Jekovski/lampa-rr-mod-Jekovski
 */
(function () {
  'use strict';

  var PLUGIN_VERSION = '1.4.2';
  var PLUGIN_ID = 'rr_jekovski';
  var MENU_TITLE = 'Record JK';
  var PAGE_TITLE = 'Radio Record · Jekovski';
  var STORAGE_FILTER = 'rr_jekovski_filter';
  var STORAGE_EXTRA = 'rr_jekovski_extra';
  var STORAGE_SYNC_URL = 'rr_jekovski_sync_url';
  var STORAGE_SYNC_OFF = 'rr_jekovski_sync_off';
  var STORAGE_NP_HEAD = 'rr_jekovski_np_head';
  var STORAGE_NP_BUTTON = 'rr_jekovski_np_button';
  var STORAGE_BARS = 'rr_jekovski_bars';
  var STORAGE_FEED = 'rr_jekovski_feed';
  var STORAGE_FONT = 'rr_jekovski_font';
  var STORAGE_BARS_STYLE = 'rr_jekovski_bars_style';
  var STORAGE_BARS_FROM = 'rr_jekovski_bars_from';
  var HOME_SYNC_FILE = 'rr-stations-extra.json';
  // Публичный дефолт: рядом с плагином. RRJK подставляет {rrjk-sync}/{rrjk-push}.
  var HOME_SYNC_FALLBACK = '{rrjk-sync}';
  var HOME_PUSH_FALLBACK = '{rrjk-push}';

  // Официальный API Radio Record (как в потоках Maui/hostingradio), fallback — зеркало с CORS
  var API_URL = 'https://www.radiorecord.ru/api/stations/';
  var API_FALLBACK = 'https://lampaplugins.github.io/store/stations.json';
  var HISTORY_URL = 'https://www.radiorecord.ru/api/station/history/?id=';

  /**
   * Свои станции (не зависят от API RR).
   * Для GitHub: правьте здесь или положите rr-stations-extra.json рядом с плагином.
   * Формат элемента:
   * { title, stream_320|stream|url, stream_hls?, icon_gray?, genre?:[{name}], sort? }
   */
  var EXTRA_STATIONS = [
    // {
    //   title: 'Example FM',
    //   stream_320: 'https://example.com/stream.aac',
    //   icon_gray: 'https://example.com/icon.png',
    //   genre: [{ name: 'CUSTOM' }],
    //   sort: -1
    // }
  ];

  var MENU_LOGO =
    '<svg width="38" height="31" viewBox="0 0 38 31" fill="none" xmlns="http://www.w3.org/2000/svg">' +
    '<rect x="1" y="6" width="36" height="23" rx="5" fill="#111"/>' +
    '<rect x="1" y="6" width="36" height="23" rx="5" stroke="#E8FF47" stroke-width="1.5"/>' +
    '<circle cx="13" cy="17.5" r="6.2" fill="#E8FF47"/>' +
    '<circle cx="13" cy="17.5" r="2.2" fill="#111"/>' +
    '<path d="M20.5 4 L22.2 12.2 L18 8.2 Z" fill="#FF2D55"/>' +
    '<text x="22" y="21" fill="#E8FF47" font-family="Arial Black, Arial, sans-serif" font-size="9" font-weight="800">JK</text>' +
    '</svg>';

  function toHttps(url) {
    if (!url || typeof url !== 'string') return '';
    return url.replace(/^http:\/\//i, 'https://');
  }

  function isHls(url) {
    return /\.m3u8(\?|$)/i.test(url || '');
  }

  /** Мёртвые битрейты в зеркале lampaplugins (workout32/reggae32/russianhits32 → 404). */
  function isDeadStreamUrl(url) {
    return /(workout|reggae|russianhits)(32|64)\.aacp(\?|$)/i.test(url || '');
  }

  /** Android/TV WebView плохо играет icy/aacp RR — там надёжнее HLS. */
  function prefersHlsFirst() {
    try {
      if (typeof Lampa !== 'undefined' && Lampa.Platform) {
        if (typeof Lampa.Platform.is === 'function') {
          if (
            Lampa.Platform.is('android') ||
            Lampa.Platform.is('android_tv') ||
            Lampa.Platform.is('apple_tv') ||
            Lampa.Platform.is('tizen') ||
            Lampa.Platform.is('webos') ||
            Lampa.Platform.is('orsay') ||
            Lampa.Platform.is('netcast')
          ) {
            return true;
          }
        }
        if (typeof Lampa.Platform.tv === 'function' && Lampa.Platform.tv()) return true;
        if (typeof Lampa.Platform.get === 'function') {
          if (/android|ios|apple|tizen|webos|orsay|tv/i.test(String(Lampa.Platform.get() || ''))) {
            return true;
          }
        }
      }
    } catch (e) {}
    try {
      if (window.Android || window.AndroidJS || window.webOS || window.tizen) return true;
    } catch (e2) {}
    var ua = navigator.userAgent || '';
    return /Android|iPhone|iPad|iPod|SMART-TV|SmartTV|Tizen|Web0S|WebOS|CrKey|TV/i.test(ua);
  }

  function audioCanPlayType(type) {
    try {
      var a = document.createElement('audio');
      return a.canPlayType(type);
    } catch (e) {
      return '';
    }
  }

  /** Native HLS только у реального Safari — на Android canPlayType часто врёт. */
  function canUseNativeHls() {
    if (prefersHlsFirst()) return false;
    var ua = navigator.userAgent || '';
    var safari = /Safari/i.test(ua) && !/Chrome|Chromium|Android|Edg/i.test(ua);
    if (!safari) return false;
    return !!(audioCanPlayType('application/vnd.apple.mpegurl') || audioCanPlayType('audio/mpegurl'));
  }

  function isAacpUrl(url) {
    return /\.aacp(\?|$)/i.test(url || '');
  }

  function normalizeHlsUrl(url) {
    url = toHttps(url);
    if (!url || !isHls(url)) return url;
    if (url.indexOf('/96/playlist.m3u8') === -1 && url.indexOf('playlist.m3u8') !== -1) {
      return url.replace('playlist.m3u8', '96/playlist.m3u8');
    }
    return url;
  }

  /**
   * Кандидаты потока: на desktop AAC первым, на Android/TV — только HLS, AAC в хвосте.
   */
  function streamCandidates(data) {
    if (!data) return [];
    var aac = [];
    var hlsOrOther = [];
    var seen = {};

    function add(raw, bucket) {
      var u = toHttps(String(raw || '').trim());
      if (!u || seen[u] || isDeadStreamUrl(u)) return;
      seen[u] = true;
      bucket.push(u);
    }

    add(data.stream_320, aac);
    add(data.stream_128, aac);
    add(data.stream_64, aac);
    add(data.stream, aac);
    add(data.url, aac);
    if (data.stream_hls) {
      if (isHls(data.stream_hls)) add(normalizeHlsUrl(data.stream_hls), hlsOrOther);
      else add(data.stream_hls, hlsOrOther);
    }

    if (prefersHlsFirst()) {
      var hlsOnly = hlsOrOther.filter(isHls);
      // на TV сначала строго m3u8; aacp почти всегда мёртв в WebView
      if (hlsOnly.length) return hlsOnly.concat(aac.filter(function (u) { return !isAacpUrl(u); })).concat(aac.filter(isAacpUrl));
      return hlsOrOther.concat(aac);
    }
    return aac.concat(hlsOrOther);
  }

  function pickStream(data) {
    var list = streamCandidates(data);
    return list.length ? list[0] : '';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function settingOn(name) {
    var val = Lampa.Storage.get(name, 'true');
    return val !== false && val !== 'false';
  }

  function isPluginPage() {
    try {
      return Lampa.Activity.active().component === PLUGIN_ID;
    } catch (e) {
      return false;
    }
  }

  // Текст в одну строку; если не влезает — бесшовная бегущая строка
  function setTicker(box, text) {
    text = text || '';
    if (box.data('rrj-text') === text) return;
    box.data('rrj-text', text);
    var span = '<span>' + escapeHtml(text) + '</span>';
    box.removeClass('rrj-ticker--scroll').html('<div class="rrj-ticker__line">' + span + '</div>');
    setTimeout(function () {
      if (box.data('rrj-text') !== text || !box[0]) return;
      var line = box.find('.rrj-ticker__line');
      var width = line.find('span')[0] ? line.find('span')[0].offsetWidth : 0;
      if (!box[0].clientWidth || width <= box[0].clientWidth + 1) return;
      line.html(span + span);
      var sec = Math.max(8, Math.round(text.length / 4)) + 's';
      line.css({ '-webkit-animation-duration': sec, 'animation-duration': sec });
      box.addClass('rrj-ticker--scroll');
    }, 40);
  }

  function trackLine(artist, song) {
    artist = String(artist || '').trim();
    song = String(song || '').trim();
    return artist && song ? artist + ' — ' + song : artist || song;
  }

  function getText(url, done) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.timeout = 10000;
    xhr.onload = function () {
      done(xhr.status >= 200 && xhr.status < 300 ? xhr.responseText || '' : '', xhr.responseURL || url);
    };
    xhr.onerror = xhr.ontimeout = function () {
      done('');
    };
    xhr.send();
    return function () {
      xhr.onload = xhr.onerror = xhr.ontimeout = null;
      xhr.abort();
    };
  }

  // Трек из HLS-плейлиста: #EXT-X-DATERANGE:...,X-ARTIST="...",X-TITLE="..."
  function parseHlsTrack(text) {
    var line = '';
    text.split('\n').forEach(function (row) {
      if (row.indexOf('#EXT-X-DATERANGE:') !== 0) return;
      var artist = row.match(/[:,]X-ARTIST="([^"]*)"/);
      var song = row.match(/[:,]X-TITLE="([^"]*)"/);
      if (artist || song) line = trackLine(artist && artist[1], song && song[1]);
    });
    return line;
  }

  // В master-плейлисте берём последний (самый лёгкий) вариант
  function hlsVariant(text, base) {
    if (text.indexOf('#EXT-X-STREAM-INF') < 0) return '';
    var rows = text.split('\n').filter(function (row) {
      return row.trim() && row.charAt(0) !== '#';
    });
    var path = rows.length ? rows[rows.length - 1].trim() : '';
    if (!path || /^https?:\/\//i.test(path)) return path;
    if (path.charAt(0) === '/') return base.replace(/^(https?:\/\/[^\/]+).*$/i, '$1') + path;
    return base.replace(/[?#].*$/, '').replace(/[^\/]*$/, '') + path;
  }

  function decodeBytes(bytes) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
      try {
        return new TextDecoder('windows-1251').decode(bytes);
      } catch (e2) {
        return '';
      }
    }
  }

  // Трек из обычного потока (ICY): читаем до первого блока StreamTitle и закрываем
  function getIcyTrack(url, done) {
    var LIMIT = 96 * 1024;
    var reader = null;
    var finished = false;
    var timer = null;

    function finish(text) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (reader) {
        try {
          var closing = reader.cancel();
          if (closing && closing.catch) closing.catch(function () {});
        } catch (e) {}
      }
      if (done) done(text || '');
    }

    if (typeof fetch !== 'function' || typeof TextDecoder === 'undefined') {
      finish('');
      return function () {};
    }

    timer = setTimeout(finish, 10000);

    fetch(url, { headers: { 'Icy-MetaData': '1' }, cache: 'no-store' })
      .then(function (res) {
        if (!res.body || !res.body.getReader) return finish('');
        reader = res.body.getReader();
        if (finished) {
          reader.cancel();
          return;
        }
        if (!res.ok) return finish('');
        var data = new Uint8Array(0);

        function next() {
          return reader.read().then(function (part) {
            if (finished) return;
            if (part.done) return finish('');
            var joined = new Uint8Array(data.length + part.value.length);
            joined.set(data);
            joined.set(part.value, data.length);
            data = joined;

            var raw = '';
            for (var i = 0; i < data.length; i += 8192) {
              raw += String.fromCharCode.apply(null, data.subarray(i, i + 8192));
            }
            var from = raw.indexOf("StreamTitle='");
            var to = from < 0 ? -1 : raw.indexOf("';", from);
            if (to >= 0) return finish(decodeBytes(data.subarray(from + 13, to)).trim());
            if (data.length > LIMIT) return finish('');
            return next();
          });
        }
        return next();
      })
      .catch(function () {
        finish('');
      });

    return function () {
      done = null;
      finish('');
    };
  }

  function pluginScriptSrc() {
    var list = document.getElementsByTagName('script');
    for (var i = 0; i < list.length; i++) {
      var src = list[i].src || '';
      if (/rr-jekovski\.js|\/rrjk\.js/i.test(src)) return src;
    }
    return '';
  }

  function pluginDir() {
    var src = pluginScriptSrc();
    if (src) return src.replace(/[^\/?#]+([?#].*)?$/, '');
    return '';
  }

  /** Плагин отдан модулем NextGen RRJK (/rrjk.js). */
  function isRrjkModule() {
    return /\/rrjk\.js(\?|$)/i.test(pluginScriptSrc());
  }

  function resolvePlaceholder(val) {
    val = String(val || '').trim();
    if (!val || val.indexOf('{rrjk-') === 0) return '';
    return val;
  }

  function stationGenres(st) {
    var list = [];
    (st.genre || []).forEach(function (g) {
      if (g && g.name) list.push(String(g.name));
    });
    return list;
  }

  function genreLabel(name) {
    var map = {
      HOUSE: 'House',
      POP: 'Pop',
      OLDSCHOOL: 'Oldschool',
      CHILL: 'Chill',
      BASS: 'Bass',
      DRUM: 'Drum',
      TRANCE: 'Trance',
      'RAP/URBAN': 'Rap',
      HARD: 'Hard',
      BREAKS: 'Breaks',
      TECHNO: 'Techno',
      RUSSIAN: 'Russian',
      CUSTOM: 'Свои'
    };
    return map[name] || name;
  }

  function normalizeExtra(st, idx, isUser) {
    if (!st || typeof st !== 'object') return null;
    var title = st.title || st.name || 'Station ' + (idx + 1);
    var stream = pickStream(st);
    if (!stream && !st.stream_hls) return null;
    return {
      id: st.id || 'extra_' + idx + '_' + title.replace(/\s+/g, '_').slice(0, 24),
      title: title,
      stream_320: st.stream_320 || st.stream || st.url || '',
      stream_128: st.stream_128 || '',
      stream_64: st.stream_64 || '',
      stream_hls: st.stream_hls || '',
      icon_gray: st.icon_gray || st.icon || '',
      icon_fill_colored: st.icon_fill_colored || st.icon || '',
      genre: st.genre && st.genre.length ? st.genre : [{ name: 'CUSTOM' }],
      sort: typeof st.sort === 'number' ? st.sort : -1000 + idx,
      new: !!st.new,
      _extra: true,
      _user: !!(isUser || st.user || st._user)
    };
  }

  function readStorageExtra() {
    var list = [];
    try {
      var raw = Lampa.Storage.get(STORAGE_EXTRA, '[]');
      if (typeof raw === 'string') raw = JSON.parse(raw || '[]');
      if (Array.isArray(raw)) list = raw;
    } catch (e) {}
    return list;
  }

  function writeStorageExtra(list) {
    try {
      Lampa.Storage.set(STORAGE_EXTRA, JSON.stringify(list || []));
    } catch (e) {}
  }

  function toStorageShape(st) {
    return {
      id: st.id,
      title: st.title,
      stream_320: st.stream_320 || pickStream(st),
      stream_hls: st.stream_hls || '',
      icon_gray: st.icon_gray || st.icon || '',
      genre: [{ name: 'CUSTOM' }],
      user: true
    };
  }

  function stationKey(st) {
    return ((st && st.title) || '') + '|' + pickStream(st);
  }

  function dedupeByStationKey(list) {
    var seen = {};
    var out = [];
    (list || []).forEach(function (st) {
      if (!st) return;
      var key = stationKey(st).toLowerCase();
      if (!key || key === '|' || seen[key]) return;
      seen[key] = true;
      out.push(st);
    });
    return out;
  }

  function loadExtraStations(done) {
    var fileList = [];
    var seen = {};

    function addAll(arr, isUser) {
      var out = [];
      (arr || []).forEach(function (st, idx) {
        var n = normalizeExtra(st, idx, isUser);
        if (!n) return;
        var key = stationKey(n).toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        out.push(n);
      });
      return out;
    }

    fileList = addAll(EXTRA_STATIONS, false);
    var userList = addAll(readStorageExtra(), true);

    // Когда sync включён — rr-stations-extra.json тянем только через pull в «Свои».
    // Иначе один файл попадал и в file, и в user → дубликаты (2 станции становились 3).
    if (getSyncUrl()) {
      done({ file: fileList, user: userList });
      return;
    }

    var dir = pluginDir();
    if (!dir) {
      done({ file: fileList, user: userList });
      return;
    }

    var net = new Lampa.Reguest();
    try {
      if (net.timeout) net.timeout(8000);
    } catch (e) {}
    net.silent(
      dir + 'rr-stations-extra.json',
      function (data) {
        try {
          if (typeof data === 'string') data = JSON.parse(data);
          var arr = data && Array.isArray(data.stations) ? data.stations : data;
          fileList = fileList.concat(addAll(arr, false));
        } catch (e) {}
        done({ file: fileList, user: userList });
      },
      function () {
        done({ file: fileList, user: userList });
      }
    );
  }

  function stationIcon(data) {
    // как в RadioRJ: gray outline смотрится аккуратнее на тёмном фоне
    return toHttps(
      (data &&
        (data.icon_gray ||
          data.icon_fill_white ||
          data.icon_fill_colored ||
          data.bg_image_mobile ||
          data.icon)) ||
        ''
    );
  }

  function placeholderIcon() {
    return (
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">' +
          '<rect width="80" height="80" rx="10" fill="#1c1c1c"/>' +
          '<circle cx="28" cy="40" r="14" fill="none" stroke="#6a6a6a" stroke-width="3"/>' +
          '<circle cx="28" cy="40" r="5" fill="#6a6a6a"/>' +
          '<path d="M42 28v24c6-3 12-4 18-3V25c-6-1-12 0-18 3z" fill="#6a6a6a"/>' +
          '</svg>'
      )
    );
  }

  function normalizeApiStation(st) {
    if (!st) return st;
    st.stream_320 = toHttps(st.stream_320 || '');
    st.stream_128 = toHttps(st.stream_128 || '');
    st.stream_64 = toHttps(st.stream_64 || '');
    st.stream_hls = toHttps(st.stream_hls || '');
    // lampaplugins: в stream_320 иногда лежит *32.aacp (404) — чистим
    ['stream_320', 'stream_128', 'stream_64'].forEach(function (key) {
      if (isDeadStreamUrl(st[key])) st[key] = '';
    });
    st.icon_gray = toHttps(st.icon_gray || '');
    st.icon_fill_colored = toHttps(st.icon_fill_colored || '');
    st.icon_fill_white = toHttps(st.icon_fill_white || '');
    st.bg_image_mobile = toHttps(st.bg_image_mobile || '');
    return st;
  }

  function defaultHomeSyncUrl() {
    if (isRrjkModule()) {
      var src = pluginScriptSrc();
      return src.replace(/\/rrjk\.js([?#].*)?$/i, '/rrjk/stations');
    }
    var fallback = resolvePlaceholder(HOME_SYNC_FALLBACK);
    if (fallback) return fallback;
    var dir = pluginDir();
    if (dir) return dir + HOME_SYNC_FILE;
    return '';
  }

  function defaultHomePushUrl() {
    if (isRrjkModule()) {
      var src = pluginScriptSrc();
      return src.replace(/\/rrjk\.js([?#].*)?$/i, '/rrjk/stations');
    }
    var fallback = resolvePlaceholder(HOME_PUSH_FALLBACK);
    if (fallback) return fallback;
    // Writer :9120 снят — публикация только через модуль RRJK (/rrjk.js)
    try {
      var sync = defaultHomeSyncUrl();
      if (/\/rrjk\/stations(\?|$)/i.test(sync) || /\/rrjk\/rr-stations-extra\.json/i.test(sync)) {
        return sync;
      }
    } catch (e) {}
    return '';
  }

  function isSyncDisabled() {
    try {
      return Lampa.Storage.get(STORAGE_SYNC_OFF, 'false') === 'true' || Lampa.Storage.get(STORAGE_SYNC_OFF, false) === true;
    } catch (e) {
      return false;
    }
  }

  function setSyncDisabled(off) {
    try {
      Lampa.Storage.set(STORAGE_SYNC_OFF, off ? 'true' : 'false');
    } catch (e) {}
  }

  function getSyncUrl() {
    if (isSyncDisabled()) return '';
    try {
      var custom = String(Lampa.Storage.get(STORAGE_SYNC_URL, '') || '').trim();
      if (custom) return custom;
    } catch (e) {}
    return defaultHomeSyncUrl();
  }

  function setSyncUrl(url) {
    try {
      Lampa.Storage.set(STORAGE_SYNC_URL, url || '');
      if (url) setSyncDisabled(false);
    } catch (e) {}
  }

  function getPushUrl() {
    var sync = getSyncUrl();
    if (!sync) return '';
    if (/github\.io|githubusercontent\.com|gist\.github/i.test(sync)) return '';
    // NextGen RRJK: тот же URL для GET и POST
    if (/\/rrjk\/stations(\?|$)/i.test(sync) || /\/rrjk\/rr-stations-extra\.json/i.test(sync)) {
      return sync;
    }
    // push только для своего sync (RRJK / rr-stations-extra.json), не GitHub Pages / gist
    if (sync.indexOf(HOME_SYNC_FILE) === -1) return '';
    return defaultHomePushUrl();
  }

  function item(data) {
    var node = Lampa.Template.get('rrj_item', {
      name: data.title || ''
    });
    var img = node.find('img')[0];
    var ph = placeholderIcon();
    img.onerror = function () {
      img.onerror = null;
      img.src = ph;
    };
    img.src = stationIcon(data) || ph;
    this.render = function () {
      return node;
    };
    this.destroy = function () {
      img.onerror = function () {};
      img.onload = function () {};
      img.src = '';
      node.remove();
    };
  }

  function component() {
    var network = new Lampa.Reguest();
    var scroll = new Lampa.Scroll({
      mask: true,
      over: true,
      step: 250
    });
    var items = [];
    var allStations = [];
    var apiStationsCache = [];
    var fileExtras = [];
    var userExtras = [];
    var html = $('<div class="rrj-page"></div>');
    var tabs = $('<div class="rrj-tabs"></div>');
    var body = $('<div class="category-full rrj-grid"></div>');
    var active;
    var last;
    var lastTab;
    var activeFilter = 'all';
    var focusZone = 'grid';
    var self;

    try {
      activeFilter = Lampa.Storage.get(STORAGE_FILTER, 'all') || 'all';
    } catch (e) {
      activeFilter = 'all';
    }

    function remountStations(preferFilter) {
      allStations = dedupeByStationKey(fileExtras.concat(userExtras).concat(apiStationsCache));
      if (preferFilter) activeFilter = preferFilter;
      buildTabs();
      applyFilter(activeFilter, false);
    }

    function reloadUserExtrasFromStorage() {
      var seen = {};
      userExtras = [];
      (readStorageExtra() || []).forEach(function (st, idx) {
        var n = normalizeExtra(st, idx, true);
        if (!n) return;
        var key = stationKey(n).toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        userExtras.push(n);
      });
    }

    function askText(title, value, cb, allowEmpty) {
      Lampa.Input.edit(
        {
          title: title,
          free: true,
          nosave: true,
          nomic: true,
          value: value || ''
        },
        function (val) {
          if (val) cb(String(val).trim());
          else if (allowEmpty) cb('');
          else Lampa.Controller.toggle('content');
        }
      );
    }

    function persistUserExtras(alsoPublish) {
      writeStorageExtra(userExtras.map(toStorageShape));
      // по умолчанию тихо публикуем в RRJK / sync URL; false = только локально
      if (alsoPublish !== false) publishToSync(true);
    }

    function exportUserJson() {
      return JSON.stringify(userExtras.map(toStorageShape), null, 2);
    }

    function publishToSync(silent) {
      var pushUrl = getPushUrl();
      if (!pushUrl) {
        if (!silent) {
          Lampa.Noty.show('Публикация только для домашнего файла NextGen. Для gist — Экспорт');
        }
        return;
      }
      var body = exportUserJson();
      var net = new Lampa.Reguest();
      try {
        if (net.timeout) net.timeout(12000);
      } catch (e) {}
      // native POST: body as raw json string — Reguest API varies; use fetch if available
      if (typeof fetch === 'function') {
        fetch(pushUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: body
        })
          .then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            if (!silent) Lampa.Noty.show('Сохранено на сервер');
          })
          .catch(function () {
            if (!silent) {
              Lampa.Noty.show('Локально сохранено. RRJK sync недоступен');
            }
          });
        return;
      }
      net.native(
        pushUrl,
        function () {
          if (!silent) Lampa.Noty.show('Сохранено на сервер');
        },
        function () {
          if (!silent) Lampa.Noty.show('Локально сохранено. Не удалось опубликовать на NAS');
        },
        false,
        { data: body, post: true }
      );
    }

    function importUserJson(text, modeReplace) {
      var data;
      try {
        data = JSON.parse(text);
      } catch (e) {
        Lampa.Noty.show('Неверный JSON');
        return false;
      }
      var arr = Array.isArray(data) ? data : data && data.stations;
      if (!Array.isArray(arr)) {
        Lampa.Noty.show('Ожидался массив станций');
        return false;
      }
      var incoming = [];
      arr.forEach(function (st, idx) {
        var n = normalizeExtra(st, idx, true);
        if (n) incoming.push(n);
      });
      if (modeReplace) {
        // пустой remote не затирает уже добавленные локально станции
        if (!incoming.length && userExtras.length) {
          persistUserExtras(false);
          return true;
        }
        userExtras = incoming;
      } else {
        var seen = {};
        userExtras.forEach(function (s) {
          seen[stationKey(s).toLowerCase()] = true;
        });
        // не дублируем то, что уже лежит в fileExtras
        fileExtras.forEach(function (s) {
          seen[stationKey(s).toLowerCase()] = true;
        });
        incoming.forEach(function (n) {
          var key = stationKey(n).toLowerCase();
          if (!seen[key]) {
            seen[key] = true;
            userExtras.push(n);
          }
        });
      }
      persistUserExtras(false);
      return true;
    }

    function pullSyncUrl(done, silent, modeReplace) {
      var url = getSyncUrl();
      if (!url) {
        if (!silent) Lampa.Noty.show('Синхронизация выключена');
        if (done) done(false);
        return;
      }
      var net = new Lampa.Reguest();
      try {
        if (net.timeout) net.timeout(12000);
      } catch (e) {}
      net.silent(
        url,
        function (data) {
          var text = typeof data === 'string' ? data : JSON.stringify(data);
          if (importUserJson(text, !!modeReplace)) {
            if (!silent) Lampa.Noty.show('Синхронизация: станции обновлены');
            if (done) done(true);
          } else if (done) done(false);
        },
        function () {
          if (!silent) Lampa.Noty.show('Не удалось загрузить: ' + url);
          if (done) done(false);
        }
      );
    }

    function openSyncMenu() {
      var current = getSyncUrl() || '(выключено)';
      Lampa.Select.show({
        title: 'Синхронизация',
        items: [
          { title: 'Сервер NextGen (по умолчанию)', action: 'home' },
          { title: 'Своя ссылка…', action: 'seturl' },
          { title: 'Импорт с сервера', action: 'pull' },
          { title: 'Заменить с сервера', action: 'pull_replace' },
          { title: 'Сохранить на сервер', action: 'push' },
          { title: 'Экспорт JSON', action: 'export' },
          { title: 'Импорт JSON', action: 'import' },
          { title: 'Выключить синхронизацию', action: 'off' },
          { title: 'Сейчас: ' + current.slice(0, 42), action: 'noop', noenter: true }
        ],
        onSelect: function (a) {
          if (a.action === 'noop') {
            Lampa.Controller.toggle('content');
            return;
          }
          if (a.action === 'home') {
            setSyncDisabled(false);
            setSyncUrl('');
            Lampa.Noty.show('Домашний файл: ' + defaultHomeSyncUrl());
            pullSyncUrl(function (ok) {
              if (ok) remountStations('custom');
              else Lampa.Controller.toggle('content');
            }, false, false);
            return;
          }
          if (a.action === 'seturl') {
            askText(
              'Ссылка JSON (NextGen / gist / другой URL)',
              getSyncUrl() || defaultHomeSyncUrl(),
              function (url) {
                if (!/^https?:\/\//i.test(url)) {
                  Lampa.Noty.show('Нужен http/https URL');
                  Lampa.Controller.toggle('content');
                  return;
                }
                setSyncDisabled(false);
                setSyncUrl(url);
                Lampa.Noty.show('Ссылка сохранена');
                pullSyncUrl(function (ok) {
                  if (ok) remountStations('custom');
                  else Lampa.Controller.toggle('content');
                }, false, false);
              }
            );
            return;
          }
          if (a.action === 'pull') {
            pullSyncUrl(function (ok) {
              if (ok) remountStations('custom');
              else Lampa.Controller.toggle('content');
            }, false, false);
            return;
          }
          if (a.action === 'pull_replace') {
            pullSyncUrl(function (ok) {
              if (ok) remountStations('custom');
              else Lampa.Controller.toggle('content');
            }, false, true);
            return;
          }
          if (a.action === 'push') {
            publishToSync(false);
            Lampa.Controller.toggle('content');
            return;
          }
          if (a.action === 'export') {
            askText('Экспорт — скопируйте текст', exportUserJson(), function () {
              Lampa.Controller.toggle('content');
            });
            return;
          }
          if (a.action === 'import') {
            askText('Импорт — вставьте JSON', '[]', function (text) {
              if (importUserJson(text, false)) {
                Lampa.Noty.show('Импорт выполнен');
                remountStations('custom');
              } else {
                Lampa.Controller.toggle('content');
              }
            });
            return;
          }
          if (a.action === 'off') {
            setSyncDisabled(true);
            Lampa.Noty.show('Синхронизация выключена');
            Lampa.Controller.toggle('content');
          }
        },
        onBack: function () {
          Lampa.Controller.toggle('content');
        }
      });
    }

    function openAddStation() {
      askText('Название станции', '', function (title) {
        askText('Ссылка на поток (https://...)', 'https://', function (stream) {
          if (!/^https?:\/\//i.test(stream)) {
            Lampa.Noty.show('Нужна ссылка http:// или https://');
            Lampa.Controller.toggle('content');
            return;
          }
          askText(
            'Картинка (URL, можно пусто)',
            '',
            function (icon) {
              if (icon && !/^https?:\/\//i.test(icon)) {
                Lampa.Noty.show('Картинка: нужен http/https или оставьте пусто');
                Lampa.Controller.toggle('content');
                return;
              }
              var st = normalizeExtra(
                {
                  title: title,
                  stream_320: stream,
                  icon_gray: icon || '',
                  icon: icon || '',
                  user: true
                },
                userExtras.length,
                true
              );
              if (!st) {
                Lampa.Noty.show('Не удалось добавить станцию');
                Lampa.Controller.toggle('content');
                return;
              }
              userExtras.unshift(st);
              persistUserExtras();
              Lampa.Noty.show(icon ? 'Станция добавлена' : 'Станция добавлена (без картинки)');
              remountStations('custom');
            },
            true
          );
        });
      });
    }

    function openEditStation(station) {
      if (!station || !station._user) return;
      Lampa.Select.show({
        title: station.title || 'Станция',
        items: [
          { title: 'Изменить название', action: 'title' },
          { title: 'Изменить ссылку', action: 'stream' },
          { title: 'Изменить картинку', action: 'icon' },
          { title: 'Убрать картинку', action: 'icon_clear' },
          { title: 'Удалить', action: 'remove' }
        ],
        onSelect: function (a) {
          if (a.action === 'remove') {
            userExtras = userExtras.filter(function (s) {
              return s.id !== station.id;
            });
            persistUserExtras();
            Lampa.Noty.show('Удалено');
            remountStations('custom');
            return;
          }
          if (a.action === 'icon_clear') {
            userExtras = userExtras.map(function (s) {
              if (s.id !== station.id) return s;
              s.icon_gray = '';
              s.icon_fill_colored = '';
              s.icon = '';
              return s;
            });
            persistUserExtras();
            Lampa.Noty.show('Картинка убрана');
            remountStations('custom');
            return;
          }
          if (a.action === 'icon') {
            var currentIcon = station.icon_gray || station.icon || station.icon_fill_colored || '';
            askText('URL картинки', currentIcon || 'https://', function (val) {
              if (!/^https?:\/\//i.test(val)) {
                Lampa.Noty.show('Нужна ссылка http:// или https://');
                Lampa.Controller.toggle('content');
                return;
              }
              userExtras = userExtras.map(function (s) {
                if (s.id !== station.id) return s;
                s.icon_gray = val;
                s.icon_fill_colored = val;
                s.icon = val;
                return s;
              });
              persistUserExtras();
              remountStations('custom');
            });
            return;
          }
          var field = a.action === 'title' ? 'title' : 'stream';
          var current =
            field === 'title' ? station.title : pickStream(station) || station.stream_320 || '';
          askText(field === 'title' ? 'Название' : 'Ссылка на поток', current, function (val) {
            userExtras = userExtras.map(function (s) {
              if (s.id !== station.id) return s;
              if (field === 'title') s.title = val;
              else {
                s.stream_320 = val;
                s.stream_128 = '';
                s.stream_64 = '';
                s.stream_hls = '';
              }
              return s;
            });
            persistUserExtras();
            remountStations('custom');
          });
        },
        onBack: function () {
          Lampa.Controller.toggle('content');
        }
      });
    }

    function clearItems() {
      Lampa.Arrays.destroy(items);
      items = [];
      body.empty();
      last = null;
      active = 0;
    }

    function filteredStations() {
      if (activeFilter === 'all') return allStations;
      if (activeFilter === 'new') {
        return allStations.filter(function (st) {
          return !!st.new;
        });
      }
      if (activeFilter === 'custom') {
        return allStations.filter(function (st) {
          return !!st._extra;
        });
      }
      return allStations.filter(function (st) {
        return stationGenres(st).indexOf(activeFilter) !== -1;
      });
    }

    function setActiveChip() {
      tabs.find('.rrj-tab').removeClass('rrj-tab--active');
      tabs.find('.rrj-tab[data-filter="' + activeFilter + '"]').addClass('rrj-tab--active');
    }

    function appendAddCard() {
      var node = $(
        '<div class="selector rrj-item rrj-item--add">' +
          '<div class="rrj-item__imgbox rrj-item__imgbox--add"><div class="rrj-item__plus">+</div></div>' +
          '<div class="rrj-item__name">Добавить</div>' +
          '</div>'
      );
      node.on('hover:focus', function () {
        last = node[0];
        focusZone = 'grid';
        try {
          scroll.update(node, true);
        } catch (e) {}
      });
      node.on('hover:enter', function () {
        openAddStation();
      });
      body.prepend(node);
      if (!last) last = node[0];
    }

    function applyFilter(filter, keepTabFocus) {
      if (filter === 'add') {
        openAddStation();
        return;
      }
      activeFilter = filter || 'all';
      try {
        Lampa.Storage.set(STORAGE_FILTER, activeFilter);
      } catch (e) {}
      setActiveChip();
      clearItems();
      var list = filteredStations();
      if (!list.length && activeFilter !== 'custom') {
        body.append(
          $(
            '<div class="rrj-empty rrj-empty--inline">' +
              '<div class="rrj-empty__title">В этой вкладке пусто</div>' +
              '<div class="rrj-empty__descr">Выберите другой жанр</div>' +
              '</div>'
          )
        );
      } else {
        self.append(list);
        if (activeFilter === 'custom') {
          appendAddCard();
          if (!list.length) {
            body.append(
              $(
                '<div class="rrj-empty rrj-empty--inline">' +
                  '<div class="rrj-empty__title">Пока нет своих станций</div>' +
                  '<div class="rrj-empty__descr">«+ Добавить» — новая станция. Долгий OK на «Свои» — экспорт/синхронизация</div>' +
                  '</div>'
              )
            );
          }
        }
      }
      try {
        scroll.reset();
      } catch (e) {}
      focusZone = keepTabFocus ? 'tabs' : 'grid';
      if (!keepTabFocus) last = null;
      Lampa.Controller.toggle('content');
    }

    function buildTabs() {
      tabs.empty();
      var counts = {};
      allStations.forEach(function (st) {
        stationGenres(st).forEach(function (name) {
          if (name === 'CUSTOM') return;
          counts[name] = (counts[name] || 0) + 1;
        });
      });

      var order = Object.keys(counts).sort(function (a, b) {
        return counts[b] - counts[a] || a.localeCompare(b);
      });

      var customCount = allStations.filter(function (st) {
        return !!st._extra;
      }).length;

      var chips = [{ id: 'all', label: 'Все', count: allStations.length }];
      chips.push({ id: 'custom', label: 'Свои', count: customCount });
      chips.push({ id: 'add', label: '+ Добавить', count: '' });

      var news = allStations.filter(function (st) {
        return !!st.new;
      }).length;
      if (news) chips.push({ id: 'new', label: 'Новые', count: news });

      order.forEach(function (name) {
        chips.push({ id: name, label: genreLabel(name), count: counts[name] });
      });

      var filterExists = chips.some(function (c) {
        return c.id === activeFilter;
      });
      if (!filterExists || activeFilter === 'add') activeFilter = 'all';

      chips.forEach(function (chip, idx) {
        var countHtml =
          chip.count === ''
            ? ''
            : '<span class="rrj-tab__count">' + chip.count + '</span>';
        var btn = $(
          '<div class="selector rrj-tab' +
            (chip.id === 'add' ? ' rrj-tab--add' : '') +
            '" data-filter="' +
            chip.id +
            '">' +
            '<span class="rrj-tab__label">' +
            chip.label +
            '</span>' +
            countHtml +
            '</div>'
        );
        if (chip.id === activeFilter) btn.addClass('rrj-tab--active');
        if (chip.id === activeFilter || idx === 0) lastTab = btn[0];

        btn.on('hover:focus', function () {
          lastTab = btn[0];
          focusZone = 'tabs';
        });
        btn.on('hover:enter', function () {
          if (chip.id === 'add') openAddStation();
          else applyFilter(chip.id, true);
        });
        if (chip.id === 'custom') {
          btn.on('hover:long', function () {
            openSyncMenu();
          });
        }
        tabs.append(btn);
      });
    }

    this.create = function () {
      self = this;
      this.activity.loader(true);
      html.append(tabs);

      function fail() {
        var empty = $(
          '<div class="rrj-empty">' +
            '<div class="rrj-empty__title">Не удалось загрузить станции</div>' +
            '<div class="rrj-empty__descr">Проверьте сеть или откройте плагин позже</div>' +
            '</div>'
        );
        html.append(empty);
        last = empty[0];
        self.activity.loader(false);
        self.activity.toggle();
      }

      function tryApi(url, next) {
        try {
          if (network.timeout) network.timeout(15000);
        } catch (e) {}
        network.native(
          url,
          function (data) {
            if (typeof data === 'string') {
              try {
                data = JSON.parse(data);
              } catch (e) {
                data = null;
              }
            }
            if (data && data.result && data.result.stations && data.result.stations.length) {
              self.build(data);
            } else if (next) next();
            else fail();
          },
          function () {
            if (next) next();
            else fail();
          }
        );
      }

      loadExtraStations(function (pack) {
        fileExtras = (pack && pack.file) || [];
        userExtras = (pack && pack.user) || [];

        function startApis() {
          tryApi(API_URL, function () {
            tryApi(API_FALLBACK, function () {
              if (fileExtras.length || userExtras.length) {
                self.build({ result: { stations: [] } });
              } else {
                fail();
              }
            });
          });
        }

        // replace: общий файл на NAS — источник правды, без merge-дубликатов
        if (getSyncUrl()) {
          pullSyncUrl(
            function () {
              startApis();
            },
            true,
            true
          );
        } else {
          startApis();
        }
      });

      // другая вкладка обновила localStorage — подтянуть «Свои»
      try {
        window._rrj_reload_extras = function () {
          reloadUserExtrasFromStorage();
          remountStations();
        };
        if (!window._rrj_storage_bound) {
          window._rrj_storage_bound = true;
          window.addEventListener('storage', function (e) {
            if (!e || !e.key) return;
            if (String(e.key).indexOf(STORAGE_EXTRA) === -1) return;
            try {
              if (typeof window._rrj_reload_extras === 'function') window._rrj_reload_extras();
            } catch (err) {}
          });
        }
      } catch (e) {}

      return this.render();
    };

    this.build = function (data) {
      scroll.minus();
      apiStationsCache = (data.result.stations || [])
        .map(normalizeApiStation)
        .slice()
        .sort(function (a, b) {
          return (a.sort || 0) - (b.sort || 0);
        });
      allStations = dedupeByStationKey(fileExtras.concat(userExtras).concat(apiStationsCache));
      buildTabs();
      var list = filteredStations();
      this.append(list);
      if (activeFilter === 'custom') appendAddCard();
      scroll.append(body);
      html.append(scroll.render());
      this.activity.loader(false);
      this.activity.toggle();
    };

    this.append = function (element) {
      element.forEach(function (el) {
        var card = new item(el);
        var node = card.render();
        node.on('hover:focus', function () {
          last = node[0];
          active = items.indexOf(card);
          focusZone = 'grid';
          scroll.update(node, true);
        });
        node.on('hover:enter', function () {
          var p = window.rr_jekovski_player;
          if (p && p.play) p.play(el);
        });
        if (el._user) {
          node.on('hover:long', function () {
            openEditStation(el);
          });
        }
        body.append(node);
        items.push(card);
      });
    };

    this.back = function () {
      Lampa.Activity.backward();
    };

    this.background = function () {
      Lampa.Background.immediately(
        'data:image/svg+xml;utf8,' +
          encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="36">' +
              '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
              '<stop stop-color="#0B0B0B"/><stop offset="1" stop-color="#1A1F14"/>' +
              '</linearGradient></defs>' +
              '<rect width="64" height="36" fill="url(#g)"/>' +
              '<circle cx="48" cy="10" r="10" fill="#E8FF47" fill-opacity="0.12"/>' +
              '</svg>'
          )
      );
    };

    function focusTabVertical(dir) {
      var current = tabs.find('.selector.focus')[0] || lastTab;
      if (!current) return false;
      var cur = current.getBoundingClientRect();
      var midX = (cur.left + cur.right) / 2;
      var midY = (cur.top + cur.bottom) / 2;
      var best = null;
      var bestScore = Infinity;

      tabs.find('.selector').each(function () {
        if (this === current) return;
        var r = this.getBoundingClientRect();
        var cy = (r.top + r.bottom) / 2;
        var dy = cy - midY;
        if (dir === 'down' && dy < 10) return;
        if (dir === 'up' && dy > -10) return;
        var dx = Math.abs((r.left + r.right) / 2 - midX);
        var score = Math.abs(dy) * 2 + dx;
        if (score < bestScore) {
          bestScore = score;
          best = this;
        }
      });

      if (!best) return false;
      lastTab = best;
      focusZone = 'tabs';
      Lampa.Controller.collectionFocus(best, tabs);
      return true;
    }

    this.start = function () {
      try {
        if (Lampa.Activity.active().activity !== this.activity) return;
      } catch (e) {}
      this.background();

      Lampa.Controller.add('content', {
        toggle: function () {
          if (focusZone === 'tabs') {
            Lampa.Controller.collectionSet(tabs);
            Lampa.Controller.collectionFocus(lastTab || false, tabs);
          } else {
            var root = items.length ? scroll.render() : html;
            Lampa.Controller.collectionSet(root);
            Lampa.Controller.collectionFocus(last || false, root);
          }
        },
        left: function () {
          if (Navigator.canmove('left')) Navigator.move('left');
          else if (focusZone === 'grid') Lampa.Controller.toggle('menu');
        },
        right: function () {
          Navigator.move('right');
        },
        up: function () {
          if (focusZone === 'grid') {
            if (Navigator.canmove('up')) Navigator.move('up');
            else {
              focusZone = 'tabs';
              Lampa.Controller.toggle('content');
            }
          } else if (focusTabVertical('up')) {
            // второй → первый ряд жанров
          } else if (Navigator.canmove('up')) {
            Navigator.move('up');
          } else {
            Lampa.Controller.toggle('head');
          }
        },
        down: function () {
          if (focusZone === 'tabs') {
            if (focusTabVertical('down')) {
              // первый → второй ряд жанров
            } else if (Navigator.canmove('down')) {
              Navigator.move('down');
            } else {
              focusZone = 'grid';
              Lampa.Controller.toggle('content');
            }
          } else if (Navigator.canmove('down')) {
            Navigator.move('down');
          }
        },
        back: this.back
      });
      Lampa.Controller.toggle('content');
    };

    this.pause = function () {};
    this.stop = function () {};
    this.render = function () {
      return html;
    };
    this.destroy = function () {
      network.clear();
      Lampa.Arrays.destroy(items);
      scroll.destroy();
      html.remove();
      items = null;
      allStations = null;
      network = null;
    };
  }

  /**
   * Стили шрифта: шапка, строка трека, кнопка JK — [семейство, насыщенность, размер em, заглавные].
   * Высота строк от шрифта не зависит (см. fontCss). Не загрузился — остаётся шрифт Lampa.
   */
  var FONT_DEFAULT = 'gta6';
  var fontReady = {};
  var OSWALD_TRACK = ['Oswald', 400, 0.56];
  var FONTS = {
    gta6: {
      name: 'GTA 6: закат',
      load: 'Sofia+Sans+Extra+Condensed:wght@800&family=Oswald:wght@400',
      head: ['Sofia Sans Extra Condensed', 800, 1.26, true],
      track: OSWALD_TRACK,
      button: ['Sofia Sans Extra Condensed', 800, 1.18, true],
      sunset: true
    },
    gta6wide: {
      name: 'GTA 6: широкий',
      load: 'Unbounded:wght@800&family=Oswald:wght@400',
      head: ['Unbounded', 800, 0.68],
      track: OSWALD_TRACK,
      button: ['Unbounded', 800, 0.74],
      sunset: true
    },
    gta5: {
      name: 'GTA 5: узкий',
      load: 'Oswald:wght@400;500',
      head: ['Oswald', 500, 0.9, true],
      track: OSWALD_TRACK,
      button: ['Oswald', 500, 0.9, true]
    },
    gta5script: {
      name: 'GTA 5: рукописный',
      load: 'Lobster&family=Oswald:wght@400',
      head: ['Lobster', 400, 1],
      track: OSWALD_TRACK,
      button: ['Lobster', 400, 1.05]
    },
    gta5logo: {
      name: 'GTA 5: логотип',
      load: 'Seymour+One&family=Oswald:wght@500',
      head: ['Seymour One', 400, 0.74],
      track: ['Oswald', 500, 0.56],
      button: ['Seymour One', 400, 0.74]
    },
    plain: { name: 'Обычный' }
  };

  function fontId() {
    var id = String(Lampa.Storage.get(STORAGE_FONT, FONT_DEFAULT));
    return FONTS[id] ? id : FONT_DEFAULT;
  }

  function applyFontClass(node) {
    var id = fontId();
    Object.keys(FONTS).forEach(function (key) {
      node.toggleClass('rrj-font-' + key, key === id && !!fontReady[key]);
    });
    node.toggleClass('rrj-sunset', !!FONTS[id].sunset);
    // вкладки и выделение плиток — в тон стилю
    $('body').toggleClass('rrj-tone-sunset', !!FONTS[id].sunset);
  }

  // Подгружаем только выбранный шрифт; done — когда можно заново измерить ширину текста
  function loadFont(done) {
    var id = fontId();
    var font = FONTS[id];
    var linkId = 'rrj-font-' + id;
    if (!font.load || fontReady[id] || document.getElementById(linkId)) return;

    function ready() {
      fontReady[id] = true;
      done();
    }

    var link = document.createElement('link');
    link.id = linkId;
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=' + font.load + '&display=swap';
    link.onload = function () {
      if (!document.fonts || !document.fonts.load) return setTimeout(ready, 1500);
      var waits = [font.head, font.track, font.button].map(function (f) {
        return document.fonts.load(f[1] + ' 16px "' + f[0] + '"', 'Radio Радио');
      });
      Promise.all(waits).then(
        function (res) {
          if (res[0].length && res[1].length) ready();
        },
        function () {}
      );
    };
    link.onerror = function () {
      if (link.parentNode) link.parentNode.removeChild(link); // попробуем в другой раз
    };
    document.head.appendChild(link);
  }

  function fontCss() {
    // line-height подобран так, чтобы высота строки в шапке и кнопке была одинаковой у всех шрифтов
    function rule(selector, f, height, width) {
      return (
        selector + '{font-family:"' + f[0] + '",sans-serif;font-weight:' + f[1] + ';font-size:' + f[2] + 'em' +
        ';line-height:' + (height / f[2]).toFixed(3) + (f[3] ? ';text-transform:uppercase' : '') +
        (width ? ';min-width:' + (3.7 / f[2]).toFixed(2) + 'em;max-width:' + (11 / f[2]).toFixed(2) + 'em' : '') + '}'
      );
    }
    var css = Object.keys(FONTS).map(function (key) {
      var f = FONTS[key];
      if (!f.head) return '';
      var root = '.rrj-font-' + key + ' ';
      return (
        rule(root + '.rrj-head__name', f.head, 1.15) +
        rule(root + '.rrj-head__track', f.track, 0.783) +
        rule(root + '.rrj-player__name', f.button, 1.25, true)
      );
    }).join('');

    var pink = '#FF6F91';
    var on = '.rrj-player.rrj-sunset:not(.focus)';
    var tone = '.rrj-tone-sunset ';
    return css +
      '.rrj-sunset .rrj-head__name{display:inline-block;max-width:100%;vertical-align:top;color:#FF7F8E;background:-webkit-linear-gradient(left,#FFB45E,#FF5F8F 55%,#B06BFF);background:linear-gradient(90deg,#FFB45E,#FF5F8F 55%,#B06BFF);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}' +
      '.rrj-sunset .rrj-head__track{color:#FF9EBB}' +
      '.rrj-player.rrj-sunset{border-color:rgba(255,111,145,.6);box-shadow:0 0 .7em rgba(255,111,145,.25)}' +
      '.rrj-player.rrj-sunset.focus{background:' + pink + ';border-color:' + pink + '}' +
      '.rrj-player.rrj-sunset.focus .rrj-player__badge{color:' + pink + '}' +
      on + ' .rrj-player__badge,' + on + ' .rrj-player__button i,' + on + '.stop .rrj-player__button:after{background:' + pink + '}' +
      on + '.stop .rrj-player__button{border-color:' + pink + '}' +
      on + '.loading .rrj-player__button:before{border-top-color:' + pink + '}' +
      on + '.rrj-bars-5 .rrj-player__button i+i{background:none;border-color:' + pink + '}' +
      tone + '.rrj-tab--active{background:rgba(255,111,145,.16);border-color:' + pink + ';color:' + pink + '}' +
      tone + '.rrj-tab--active .rrj-tab__count{color:' + pink + '}' +
      tone + '.rrj-tab--add{border-color:rgba(255,111,145,.55);color:' + pink + '}' +
      tone + '.rrj-tab.focus{background:' + pink + ';border-color:' + pink + ';color:#111}' +
      tone + '.rrj-tab.focus .rrj-tab__count{color:#111}' +
      tone + '.rrj-item__imgbox--add{border-color:rgba(255,111,145,.55);background:rgba(255,111,145,.06)}' +
      tone + '.rrj-item__plus,' + tone + '.rrj-item.focus .rrj-item__name{color:' + pink + '}' +
      tone + '.rrj-item.focus .rrj-item__imgbox{border-color:' + pink + ';box-shadow:0 0 0 .2em ' + pink + ',0 0 1.1em rgba(255,111,145,.45)}';
  }

  // Виды индикатора: bands — границы полос в бинах FFT (~90 Гц на бин), map — какая полоса у какого элемента
  var BANDS_4 = [[1, 3], [3, 9], [9, 30], [30, 90]];
  var BAR_STYLES = {
    1: { name: 'Классика', bands: BANDS_4, map: [0, 1, 2, 3], min: 0.15, fn: 'scaleY' },
    2: {
      name: 'Эквалайзер',
      bands: [[1, 2], [2, 4], [4, 8], [8, 16], [16, 32], [32, 60], [60, 100]],
      map: [0, 1, 2, 3, 4, 5, 6],
      min: 0.1,
      fn: 'scaleY'
    },
    3: { name: 'Волна', bands: BANDS_4, map: [3, 2, 1, 0, 1, 2, 3], min: 0.12, fn: 'scaleY' },
    4: { name: 'Точки', bands: BANDS_4, map: [3, 1, 0, 1, 3], min: 0.3, fn: 'scale' },
    5: { name: 'Пульс', bands: BANDS_4, map: [0, 1, 3], min: 0.45, fn: 'scale' },
    6: {
      name: 'Заливка фона',
      bands: [
        [1, 2], [2, 3], [3, 4], [4, 5], [5, 7], [7, 9], [9, 12], [12, 16],
        [16, 21], [21, 27], [27, 35], [35, 45], [45, 57], [57, 72], [72, 90], [90, 110]
      ],
      map: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
      min: 0.06,
      fn: 'scaleY'
    }
  };

  var BAR_FROM = { auto: 'Авто', center: 'От центра', bottom: 'Снизу', top: 'Сверху' };

  function barStyleId() {
    var id = String(Lampa.Storage.get(STORAGE_BARS_STYLE, '1'));
    return BAR_STYLES[id] ? id : '1';
  }

  /**
   * Полоски в кнопке JK по реальному звуку.
   * Анализируем копию (captureStream), сам звук идёт как шёл — заглушить его нельзя.
   * Не поддерживается или копия пустая → остаётся обычная CSS-анимация.
   */
  function soundBars(audio, html) {
    var ctx = null;
    var source = null;
    var analyser = null;
    var frame = 0;

    // нарисовать выбранный в настройках вид
    function build() {
      var id = barStyleId();
      Object.keys(BAR_STYLES).forEach(function (key) {
        html.toggleClass('rrj-bars-' + key, key === id);
      });
      var from = Lampa.Storage.get(STORAGE_BARS_FROM, 'auto');
      Object.keys(BAR_FROM).forEach(function (key) {
        html.toggleClass('rrj-from-' + key, key === from);
      });
      html.find('.rrj-player__button').html(new Array(BAR_STYLES[id].map.length + 1).join('<i></i>'));
    }

    function stop() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      try {
        if (source) source.disconnect();
      } catch (e) {}
      source = null;
      html.removeClass('rrj-player--live');
      html.find('.rrj-player__button i').css({ '-webkit-transform': '', transform: '' });
      try {
        if (ctx && ctx.state === 'running') ctx.suspend();
      } catch (e) {}
    }

    function start() {
      stop();
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!settingOn(STORAGE_BARS) || !AudioCtx || !audio.captureStream) return;

      try {
        var stream = audio.captureStream();
        if (!stream.getAudioTracks().length) return;
        if (!ctx) {
          ctx = new AudioCtx();
          analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          analyser.smoothingTimeConstant = 0.3;
          analyser.minDecibels = -85;
          analyser.maxDecibels = -10; // иначе громкий бас упирается в потолок
        }
        ctx.resume(); // без проверки state: suspend() из stop() мог ещё не завершиться
        source = ctx.createMediaStreamSource(stream);
        source.connect(analyser);
      } catch (e) {
        console.log('RR Jekovski', 'bars', e && e.message);
        stop();
        return;
      }

      var bars = html.find('.rrj-player__button i').toArray();
      var data = new Uint8Array(analyser.frequencyBinCount);
      var style = BAR_STYLES[barStyleId()];
      var state = style.bands.map(function () {
        return { low: -1, high: -1, level: 0 };
      });
      var last = 0;

      function draw(now) {
        frame = requestAnimationFrame(draw);
        if (now - last < 30) return; // ~30 кадров/с, чтобы не грузить ТВ
        last = now;
        analyser.getByteFrequencyData(data);

        var loud = 0;
        var levels = style.bands.map(function (band, i) {
          var sum = 0;
          for (var n = band[0]; n < band[1]; n++) sum += data[n];
          var val = sum / (band[1] - band[0]);
          var st = state[i];
          loud += val;
          // подстраиваемся под станцию: границы за секунду-две подтягиваются к текущему уровню
          if (val && st.low < 0) st.low = st.high = val;
          st.high = val > st.high ? val : st.high + (val - st.high) * 0.02;
          st.low = val < st.low ? val : st.low + (val - st.low) * 0.02;
          var target = Math.max(0, val - st.low) / Math.max(14, st.high - st.low);
          // вверх резко, вниз плавно
          st.level += (target - st.level) * (target > st.level ? 0.6 : 0.2);
          return st.level;
        });

        // тишина или пустая копия — пусть играет обычная анимация
        html.toggleClass('rrj-player--live', loud > 0);
        if (!loud) return;
        bars.forEach(function (bar, i) {
          var scale = style.fn + '(' + (style.min + (1 - style.min) * levels[style.map[i]]).toFixed(3) + ')';
          bar.style.webkitTransform = scale;
          bar.style.transform = scale;
        });
      }

      frame = requestAnimationFrame(draw);
    }

    build();
    return { start: start, stop: stop, build: build };
  }

  function player() {
    var html = Lampa.Template.get('rrj_player', {});
    var audio = new Audio();
    var url = '';
    var urlCandidates = [];
    var urlIndex = 0;
    var played = false;
    var hls;
    var currentTitle = '';
    var currentStation = null;
    var currentTrack = '';
    var npTimer = null;
    var npAbort = null;
    var npHlsUrl = '';
    var npGen = 0;
    var npNetwork = new Lampa.Reguest();
    var tryingFallback = false;
    var ignoreAudioErrors = false;
    var playGen = 0;
    var watchTimer = null;
    var bars = soundBars(audio, html);
    var noCors = {};
    var REPEAT_DELAYS = [1500, 3000]; // паузы перед повтором, если у станции один адрес
    var repeats = 0;
    var feed = null; // подача потока в браузер по частям (MediaSource)
    var feedTimer = null;
    var noFeed = {};

    function clearWatchdog() {
      if (watchTimer) {
        clearTimeout(watchTimer);
        watchTimer = null;
      }
    }

    function armWatchdog() {
      clearWatchdog();
      var gen = playGen;
      watchTimer = setTimeout(function () {
        if (gen !== playGen) return;
        if (isActivelyPlaying()) return;
        console.log('RR Jekovski', 'watchdog', url, 'ready ' + audio.readyState + ' net ' + audio.networkState + ' paused ' + audio.paused);
        if (tryNextStream('watchdog')) return;
        html.toggleClass('loading', false);
        html.toggleClass('stop', true);
        html.toggleClass('playing', false);
        Lampa.Noty.show('Не удалось запустить поток');
      }, 10000);
    }

    function isActivelyPlaying() {
      try {
        return played || (!audio.paused && !audio.ended && audio.readyState > 2);
      } catch (e) {
        return played;
      }
    }

    audio.addEventListener('playing', function () {
      if (feed) Lampa.Storage.set(STORAGE_FEED, navigator.userAgent);
      played = true;
      tryingFallback = false;
      clearWatchdog();
      html.toggleClass('loading', false);
      html.toggleClass('stop', false);
      html.toggleClass('playing', true);
      bars.start();
    });

    audio.addEventListener('waiting', function () {
      if (!ignoreAudioErrors) html.toggleClass('loading', true);
    });

    audio.addEventListener('error', function () {
      if (ignoreAudioErrors) return;
      if (isActivelyPlaying()) return;
      if (tryNextStream('audio error')) return;
      clearWatchdog();
      html.toggleClass('loading', false);
      html.toggleClass('stop', true);
      html.toggleClass('playing', false);
      if (url) Lampa.Noty.show('Ошибка потока: ' + (currentTitle || 'Radio'));
    });

    function destroyHls() {
      if (hls) {
        try {
          hls.destroy();
        } catch (e) {}
        hls = false;
      }
    }

    function canFeed() {
      try {
        return !!(
          window.MediaSource && window.fetch && window.AbortController && window.ReadableStream &&
          MediaSource.isTypeSupported('audio/mpeg')
        );
      } catch (e) {
        return false;
      }
    }

    function stopFeed() {
      if (feedTimer) {
        clearTimeout(feedTimer);
        feedTimer = null;
      }
      if (!feed) return;
      var old = feed;
      feed = null;
      try {
        old.abort.abort();
      } catch (e) {}
      try {
        URL.revokeObjectURL(old.src);
      } catch (e) {}
    }

    // Новые Edge/Chrome копят около 1 МБ прямого MP3-потока, прежде чем дать звук, — это минута и больше.
    // Тот же поток, поданный частями, играет сразу.
    function startFeed() {
      stopFeed();
      var link = url;
      var media = new MediaSource();
      var me = { abort: new AbortController(), src: URL.createObjectURL(media) };
      var fed = false;
      feed = me;
      console.log('RR Jekovski', 'feed', link);

      function fail(e) {
        if (feed !== me) return;
        console.log('RR Jekovski', 'feed fail', e && e.message);
        if (fed) {
          // звук уже шёл — обрыв, как у обычного потока
          try {
            media.endOfStream();
          } catch (err) {}
          return;
        }
        noFeed[link] = true;
        stopFeed();
        armWatchdog();
        load();
      }

      media.addEventListener('sourceopen', function () {
        if (feed !== me || media.sourceBuffers.length) return;
        fetch(link, { signal: me.abort.signal, cache: 'no-store' })
          .then(function (res) {
            if (feed !== me) return;
            var type = String(res.headers.get('content-type') || '').split(';')[0];
            if (!res.ok || !res.body || !MediaSource.isTypeSupported(type)) throw new Error('feed ' + res.status + ' ' + type);
            var reader = res.body.getReader();
            var buffer = media.addSourceBuffer(type);

            function next() {
              reader.read().then(function (part) {
                if (feed !== me) return;
                if (part.done) throw new Error('stream end');
                buffer.appendBuffer(part.value);
                fed = true;
              }).catch(fail);
            }

            buffer.addEventListener('updateend', function () {
              if (feed !== me) return;
              try {
                // проигранное не копим
                if (audio.currentTime > 90 && buffer.buffered.length && buffer.buffered.start(0) < audio.currentTime - 60) {
                  buffer.remove(0, audio.currentTime - 30);
                  return;
                }
              } catch (e) {}
              next();
            });
            next();
          })
          .catch(fail);
      });

      audio.src = me.src;
      start();
    }

    // Обычный запуск не дал даже заголовка за 2 с — переходим на подачу частями и запоминаем это для браузера
    function armFeed() {
      var link = url;
      feedTimer = setTimeout(function () {
        feedTimer = null;
        if (url !== link || tryingFallback || isActivelyPlaying()) return;
        if (audio.readyState === 0 && audio.networkState === 2) startFeed();
      }, 2000);
    }

    function clearAudioSrc() {
      stopFeed();
      ignoreAudioErrors = true;
      try {
        audio.pause();
      } catch (e) {}
      audio.removeAttribute('src');
      try {
        audio.load();
      } catch (e) {}
      setTimeout(function () {
        ignoreAudioErrors = false;
      }, 80);
    }

    // Кнопка JK + вторая строка под названием плагина
    function renderTrack() {
      var onPage = isPluginPage();
      var inHead = settingOn(STORAGE_NP_HEAD);
      var inButton = settingOn(STORAGE_NP_BUTTON) && !(onPage && inHead);

      setTicker(html.find('.rrj-player__name'), (inButton && currentTrack) || currentTitle || 'Radio Record');

      if (!onPage) return; // чужой заголовок не трогаем, Lampa ставит его сама
      var title = $('.head .head__title').first();
      var head = title.find('.rrj-head');
      if (!head.length) {
        title.html('<div class="rrj-head"><div class="rrj-head__name"></div><div class="rrj-head__track"></div></div>');
        head = title.find('.rrj-head');
        head.find('.rrj-head__name').text(PAGE_TITLE);
      }
      applyFontClass(head);
      var row = head.find('.rrj-head__track');
      row.toggleClass('hide', !inHead || !currentTrack);
      setTicker(row, inHead ? currentTrack : '');
    }

    // сменился стиль или догрузился шрифт — ширина текста другая, бегущую строку считаем заново
    this.renderFont = function () {
      function redraw() {
        applyFontClass(html);
        html.find('.rrj-player__name').removeData('rrj-text');
        $('.rrj-head__track').removeData('rrj-text');
        renderTrack();
      }
      redraw();
      loadFont(redraw);
    };

    this.renderTrack = renderTrack;

    this.renderBars = function () {
      bars.stop();
      bars.build();
      if (isActivelyPlaying()) bars.start();
    };

    function setTrack(line) {
      currentTrack = line || '';
      renderTrack();
    }

    function stopNowPlaying() {
      npGen += 1;
      if (npTimer) {
        clearInterval(npTimer);
        npTimer = null;
      }
      if (npAbort) {
        npAbort();
        npAbort = null;
      }
      npHlsUrl = '';
      try {
        npNetwork.clear();
      } catch (e) {}
      setTrack('');
    }

    function fetchNowPlaying() {
      if (!currentStation) return;
      if (npAbort) npAbort();
      npAbort = null;

      var gen = npGen;
      var hlsUrl = '';
      var plainUrl = '';
      urlCandidates.forEach(function (link) {
        if (isHls(link)) hlsUrl = hlsUrl || link;
        else plainUrl = plainUrl || link;
      });
      if (url && !isHls(url)) plainUrl = url;
      // исходный адрес, без подстановки /96/ из normalizeHlsUrl
      if (isHls(currentStation.stream_hls)) hlsUrl = toHttps(currentStation.stream_hls);

      function alive(fn) {
        return function (res, finalUrl) {
          if (gen !== npGen) return;
          npAbort = null;
          fn(res, finalUrl);
        };
      }

      function fromPlain() {
        if (!plainUrl) return fromApi();
        npAbort = getIcyTrack(plainUrl, alive(function (line) {
          if (line) setTrack(line);
          else fromApi();
        }));
      }

      if (!hlsUrl) return fromPlain();

      // Адрес варианта запоминаем, чтобы не открывать новую сессию на каждый опрос
      if (npHlsUrl) {
        npAbort = getText(npHlsUrl, alive(function (text) {
          var line = parseHlsTrack(text);
          if (line) setTrack(line);
          else npHlsUrl = '';
        }));
        return;
      }

      npAbort = getText(hlsUrl, alive(function (text, finalUrl) {
        var variant = hlsVariant(text, finalUrl);
        if (!variant) {
          var own = parseHlsTrack(text);
          if (own) setTrack(own);
          else fromPlain();
          return;
        }
        npAbort = getText(variant, alive(function (body) {
          var line = parseHlsTrack(body);
          if (!line) return fromPlain();
          npHlsUrl = variant;
          setTrack(line);
        }));
      }));
    }

    // API Radio Record не отдаёт CORS — доступен только через нативный запрос Android
    function fromApi() {
      if (!currentStation || currentStation._extra || !/^\d+$/.test(String(currentStation.id))) return;
      try {
        if (!Lampa.Platform.is('android')) return;
      } catch (e) {
        return;
      }
      var gen = npGen;
      npNetwork.native(
        HISTORY_URL + currentStation.id,
        function (data) {
          if (gen !== npGen) return;
          var hist = data && data.result && data.result.history;
          var line = hist && hist[0] ? trackLine(hist[0].artist, hist[0].song) : '';
          if (line) setTrack(line);
        },
        function () {}
      );
    }

    function startNowPlaying() {
      stopNowPlaying();
      fetchNowPlaying();
      npTimer = setInterval(fetchNowPlaying, 15000);
    }

    function tryNextStream(reason) {
      if (tryingFallback) return true;
      if (isActivelyPlaying()) return true;
      // поток не пускает с CORS — тот же адрес ещё раз, без анализа звука
      var retryPlain = audio.crossOrigin && !noCors[url] && reason !== 'watchdog';
      var hasNext = urlIndex + 1 < urlCandidates.length;
      var repeat =
        !retryPlain && !hasNext && urlCandidates.length === 1 && reason !== 'not allowed' && repeats < REPEAT_DELAYS.length;
      if (!retryPlain && !hasNext && !repeat) return false;
      tryingFallback = true;
      var delay = repeat ? REPEAT_DELAYS[repeats++] : 30;
      if (retryPlain) noCors[url] = true;
      else if (repeat) delete noCors[url]; // не ответил и без CORS — дело было не в нём
      else if (hasNext) urlIndex += 1;
      url = urlCandidates[urlIndex];
      console.log('RR Jekovski', 'fallback', reason, url);
      clearWatchdog();
      destroyHls();
      clearAudioSrc();
      html.toggleClass('loading', true);
      html.toggleClass('stop', false);
      var gen = playGen;
      setTimeout(function () {
        if (gen !== playGen) return;
        tryingFallback = false;
        prepare();
      }, delay);
      return true;
    }

    function prepare() {
      destroyHls();
      stopFeed();
      bars.stop();
      audio.removeAttribute('crossorigin');

      if (!url) {
        clearWatchdog();
        Lampa.Noty.show('Нет URL потока');
        return;
      }

      console.log('RR Jekovski', 'try', url);
      armWatchdog();

      if (!isHls(url)) {
        var feedable = !noFeed[url] && canFeed();
        if (feedable && !/aac/i.test(url) && Lampa.Storage.get(STORAGE_FEED, '') === navigator.userAgent) {
          startFeed();
          return;
        }
        load();
        if (feedable) armFeed();
        return;
      }

      // На Android/TV canPlayType(m3u8) часто врёт → крутилка без звука
      if (canUseNativeHls()) {
        load();
        return;
      }
      if (typeof Hls !== 'undefined' && Hls.isSupported()) {
        try {
          hls = new Hls({
            enableWorker: false,
            lowLatencyMode: false,
            maxBufferLength: 30
          });
          hls.attachMedia(audio);
          hls.loadSource(url);
          hls.on(Hls.Events.MANIFEST_PARSED, function () {
            start();
          });
          hls.on(Hls.Events.ERROR, function (_e, data) {
            if (data && data.fatal) {
              destroyHls();
              if (tryNextStream('hls fatal')) return;
              if (isActivelyPlaying()) return;
              clearWatchdog();
              Lampa.Noty.show('Ошибка HLS потока');
              stop();
            }
          });
        } catch (e) {
          if (tryNextStream('hls exception')) return;
          clearWatchdog();
          Lampa.Noty.show('HLS недоступен на устройстве');
          load();
        }
        return;
      }

      // Нет Hls.js — на TV пробуем системный плеер Lampa (ExoPlayer)
      if (prefersHlsFirst() && tryLampaPlayer(url)) return;

      if (tryNextStream('hls unsupported')) return;
      load();
    }

    function tryLampaPlayer(streamUrl) {
      try {
        if (!Lampa.Player || typeof Lampa.Player.play !== 'function') return false;
        clearWatchdog();
        html.toggleClass('loading', false);
        html.toggleClass('stop', false);
        html.toggleClass('playing', true);
        played = true;
        Lampa.Player.play({
          title: currentTitle || 'Radio Record',
          url: streamUrl
        });
        console.log('RR Jekovski', 'lampa player', streamUrl);
        return true;
      } catch (e) {
        console.log('RR Jekovski', 'lampa player fail', e && e.message);
        return false;
      }
    }

    function load() {
      // для полосок нужен CORS; если анализ недоступен — не трогаем
      if (audio.captureStream && settingOn(STORAGE_BARS) && !noCors[url]) audio.crossOrigin = 'anonymous';
      audio.src = url;
      audio.load();
      start();
    }

    function start() {
      var gen = playGen;
      var playPromise;
      try {
        playPromise = audio.play();
      } catch (e) {}
      if (playPromise !== undefined) {
        playPromise
          .then(function () {
            if (gen !== playGen) return;
            played = true;
            clearWatchdog();
            html.toggleClass('loading', false);
            html.toggleClass('stop', false);
            html.toggleClass('playing', true);
          })
          .catch(function (e) {
            if (gen !== playGen) return;
            var name = (e && e.name) || '';
            // AbortError — нормально при смене src / повторном play()
            if (name === 'AbortError') return;
            if (isActivelyPlaying() || tryingFallback) return;
            console.log('RR Jekovski', 'play error:', e && e.message);
            if (tryNextStream(name === 'NotAllowedError' ? 'not allowed' : 'play reject')) return;
            if (isActivelyPlaying()) return;
            clearWatchdog();
            html.toggleClass('loading', false);
            html.toggleClass('stop', true);
            Lampa.Noty.show('Не удалось запустить поток');
          });
      }
    }

    function play() {
      playGen += 1;
      played = false;
      tryingFallback = false;
      repeats = 0;
      clearWatchdog();
      html.toggleClass('loading', true);
      html.toggleClass('stop', false);
      html.toggleClass('playing', false);
      prepare();
    }

    function stop() {
      playGen += 1;
      played = false;
      tryingFallback = false;
      clearWatchdog();
      html.toggleClass('stop', true);
      html.toggleClass('loading', false);
      html.toggleClass('playing', false);
      bars.stop();
      destroyHls();
      clearAudioSrc();
      stopNowPlaying();
    }

    html.on('hover:enter', function () {
      if (played) {
        stop();
      } else if (url) {
        play();
        startNowPlaying();
      }
    });

    this.create = function () {
      if (html.parent() && html.parent().length) return;

      var actions = $('.head__actions').first();
      if (actions.length) {
        var anchor = actions.find('.open--search').first();
        if (!anchor.length) anchor = actions.find('[class*="search"]').first();
        if (!anchor.length) anchor = actions.children().first();
        if (anchor.length) anchor.before(html);
        else actions.prepend(html);
        html.removeClass('rrj-player--float');
        return;
      }

      html.addClass('rrj-player--float');
      $('body').append(html);
    };

    this.play = function (data) {
      this.create();
      stop();
      currentStation = data || null;
      urlCandidates = streamCandidates(data);
      urlIndex = 0;
      url = urlCandidates[0] || '';
      currentTitle = (data && data.title) || '';
      html.find('.rrj-player__badge').text('JK');
      renderTrack();
      html.removeClass('hide');
      if (!url) {
        Lampa.Noty.show('У станции нет потока');
        return;
      }
      play();
      startNowPlaying();
    };

    this.stop = function () {
      stop();
      html.addClass('hide');
    };
  }

  function addSettings() {
    if (!Lampa.SettingsApi) return;

    function redraw() {
      setTimeout(window.rr_jekovski_player.renderTrack, 0);
    }

    Lampa.SettingsApi.addComponent({
      component: PLUGIN_ID,
      icon: MENU_LOGO,
      name: PAGE_TITLE
    });
    var fonts = {};
    Object.keys(FONTS).forEach(function (key) {
      fonts[key] = FONTS[key].name;
    });
    Lampa.SettingsApi.addParam({
      component: PLUGIN_ID,
      param: { name: STORAGE_FONT, type: 'select', values: fonts, default: FONT_DEFAULT },
      field: {
        name: 'Стиль шрифта',
        description: 'Название, трек и кнопка JK. Шрифт загружается из интернета (Google Fonts)'
      },
      onChange: function () {
        setTimeout(window.rr_jekovski_player.renderFont, 0);
      }
    });
    Lampa.SettingsApi.addParam({
      component: PLUGIN_ID,
      param: { name: STORAGE_NP_HEAD, type: 'trigger', default: true },
      field: {
        name: 'Трек под названием',
        description: 'Вторая строка в шапке на странице Record JK: исполнитель и песня'
      },
      onChange: redraw
    });
    Lampa.SettingsApi.addParam({
      component: PLUGIN_ID,
      param: { name: STORAGE_NP_BUTTON, type: 'trigger', default: true },
      field: {
        name: 'Трек в кнопке JK',
        description: 'На остальных страницах Lampa. Если выключить, в кнопке останется название станции'
      },
      onChange: redraw
    });
    Lampa.SettingsApi.addParam({
      component: PLUGIN_ID,
      param: { name: STORAGE_BARS, type: 'trigger', default: true },
      field: {
        name: 'Полоски под музыку',
        description: 'Полоски в кнопке JK двигаются по звуку станции. Если выключить, останется простая анимация'
      },
      onChange: function () {
        setTimeout(window.rr_jekovski_player.renderBars, 0);
      }
    });

    var styles = {};
    Object.keys(BAR_STYLES).forEach(function (key) {
      styles[key] = key + '. ' + BAR_STYLES[key].name;
    });
    Lampa.SettingsApi.addParam({
      component: PLUGIN_ID,
      param: { name: STORAGE_BARS_STYLE, type: 'select', values: styles, default: '1' },
      field: {
        name: 'Вид полосок',
        description: 'Как выглядит индикатор звука в кнопке JK'
      },
      onChange: function () {
        setTimeout(window.rr_jekovski_player.renderBars, 0);
      }
    });
    Lampa.SettingsApi.addParam({
      component: PLUGIN_ID,
      param: { name: STORAGE_BARS_FROM, type: 'select', values: BAR_FROM, default: 'auto' },
      field: {
        name: 'Откуда растут полоски',
        description: 'Для видов 1, 2, 3 и 6. Авто: эквалайзер и заливка снизу, остальные от центра'
      },
      onChange: function () {
        setTimeout(window.rr_jekovski_player.renderBars, 0);
      }
    });
  }

  function startPlugin() {
    window[PLUGIN_ID] = true;
    try {
      console.log('RR Jekovski', PLUGIN_VERSION);
    } catch (e) {}

    Lampa.Component.add(PLUGIN_ID, component);

    Lampa.Template.add(
      'rrj_item',
      '<div class="selector rrj-item">' +
        '<div class="rrj-item__imgbox">' +
          '<img class="rrj-item__img" />' +
          '<div class="rrj-item__glow"></div>' +
        '</div>' +
        '<div class="rrj-item__name">{name}</div>' +
      '</div>'
    );

    Lampa.Template.add(
      'rrj_player',
      '<div class="selector rrj-player stop hide">' +
        '<div class="rrj-player__badge">JK</div>' +
        '<div class="rrj-player__name"></div>' +
        '<div class="rrj-player__button"></div>' +
      '</div>'
    );

    Lampa.Template.add(
      'rrj_style',
      '<style>' +
        '.rrj-page{padding-top:.15em}' +
        '.rrj-tabs{display:-webkit-box;display:-webkit-flex;display:flex;-webkit-flex-wrap:wrap;flex-wrap:wrap;-webkit-box-align:center;-webkit-align-items:center;align-items:center;gap:.45em;margin:0 .9em .85em;padding:.15em 0}' +
        '.rrj-tab{display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;-webkit-align-items:center;align-items:center;gap:.4em;padding:.38em .85em;border-radius:2em;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:#fff;font-size:.88em;white-space:nowrap;-webkit-flex-shrink:0;flex-shrink:0}' +
        '.rrj-tab__count{opacity:.45;font-size:.82em}' +
        '.rrj-tab--active{background:rgba(232,255,71,.16);border-color:#E8FF47;color:#E8FF47}' +
        '.rrj-tab--active .rrj-tab__count{opacity:.75;color:#E8FF47}' +
        '.rrj-tab.focus{background:#E8FF47;border-color:#E8FF47;color:#111}' +
        '.rrj-tab.focus .rrj-tab__count{opacity:.7;color:#111}' +
        '.rrj-tab--add{border-style:dashed;border-color:rgba(232,255,71,.55);color:#E8FF47}' +
        '.rrj-tab--add.focus{background:#E8FF47;color:#111;border-style:solid}' +
        '.rrj-empty{padding:2em 1.2em;text-align:center}' +
        '.rrj-empty--inline{width:100%;padding:1.6em .8em}' +
        '.rrj-empty__title{font-size:1.15em;font-weight:700;margin-bottom:.4em}' +
        '.rrj-empty__descr{opacity:.6;font-size:.95em}' +
        '.rrj-grid{padding-bottom:5.5em;box-sizing:border-box}' +
        '.rrj-item{box-sizing:border-box;margin:.45em .55em 1.15em;width:calc(10% - 1.1em);max-width:7.2em;-webkit-flex-shrink:0;flex-shrink:0}' +
        '.rrj-item__imgbox{background:#141414;padding-bottom:83%;position:relative;border-radius:.35em;border:1px solid rgba(255,255,255,.08)}' +
        '.rrj-item__imgbox--add{display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;-webkit-align-items:center;align-items:center;-webkit-box-pack:center;-webkit-justify-content:center;justify-content:center;border-style:dashed;border-color:rgba(232,255,71,.55);background:rgba(232,255,71,.06);padding-bottom:0;height:0;padding-top:83%}' +
        '.rrj-item__plus{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:2em;line-height:1;color:#E8FF47;font-weight:700}' +
        '.rrj-item--add.focus .rrj-item__imgbox--add{border-color:#E8FF47;box-shadow:0 0 0 .2em #E8FF47,0 0 1.1em rgba(232,255,71,.45)}' +
        '.rrj-item__img{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:contain;background:#111;border-radius:.3em;padding:8%;box-sizing:border-box}' +
        '.rrj-item__glow{display:none}' +
        '.rrj-item__name{font-size:.85em;line-height:1.2;margin-top:.45em;max-height:2.4em;overflow:hidden}' +
        '.rrj-item.focus .rrj-item__imgbox{border-color:#E8FF47;box-shadow:0 0 0 .2em #E8FF47,0 0 1.1em rgba(232,255,71,.45)}' +
        '.rrj-item.focus .rrj-item__name{color:#E8FF47}' +
        '@-webkit-keyframes rrj-pulse{0%{-webkit-transform:scale(.4)}100%{-webkit-transform:scale(1)}}' +
        '@keyframes rrj-pulse{0%{transform:scale(.4)}100%{transform:scale(1)}}' +
        '@-webkit-keyframes rrj-sound{0%{-webkit-transform:scaleY(.15)}100%{-webkit-transform:scaleY(1)}}' +
        '@keyframes rrj-sound{0%{transform:scaleY(.15)}100%{transform:scaleY(1)}}' +
        '@keyframes rrj-spin{to{transform:rotate(360deg)}}' +
        '@-webkit-keyframes rrj-marquee{0%{-webkit-transform:translate3d(0,0,0)}100%{-webkit-transform:translate3d(-50%,0,0)}}' +
        '@keyframes rrj-marquee{0%{transform:translate3d(0,0,0)}100%{transform:translate3d(-50%,0,0)}}' +
        '.rrj-ticker__line{display:inline-block;white-space:nowrap;vertical-align:top}' +
        '.rrj-ticker--scroll .rrj-ticker__line{-webkit-animation:rrj-marquee 14s linear infinite;animation:rrj-marquee 14s linear infinite}' +
        '.rrj-ticker--scroll .rrj-ticker__line span{padding-right:3em}' +
        '.rrj-head{line-height:1.15}' +
        '.rrj-head__name{overflow:hidden;text-overflow:ellipsis}' +
        '.rrj-head__track{overflow:hidden;max-width:24em;font-size:.58em;font-weight:400;line-height:1.35;color:#E8FF47}' +
        '.rrj-player{display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;-webkit-align-items:center;align-items:center;border-radius:2em;padding:.2em .7em .2em .3em;background:#141414;border:1px solid rgba(232,255,71,.5);box-shadow:0 0 .7em rgba(232,255,71,.2);margin-right:.35em;z-index:50;max-width:22em}' +
        '.rrj-player--float{position:fixed;right:1.2em;bottom:1.2em;margin:0;z-index:100}' +
        '.rrj-player__badge{width:1.4em;height:1.4em;border-radius:50%;background:#E8FF47;color:#111;font-size:.68em;font-weight:800;display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;-webkit-align-items:center;align-items:center;-webkit-box-pack:center;-webkit-justify-content:center;justify-content:center;margin-right:.45em;-webkit-flex-shrink:0;flex-shrink:0}' +
        '.rrj-player__name{margin-right:.7em;overflow:hidden;max-width:12em;-webkit-flex:1;flex:1;min-width:4em;font-weight:600;font-size:.92em}' +
        '.rrj-player__button{position:relative;width:1.35em;height:1.35em;display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;-webkit-align-items:center;align-items:center;-webkit-box-pack:center;-webkit-justify-content:center;justify-content:center;-webkit-flex-shrink:0;flex-shrink:0}' +
        '.rrj-player__button i{display:block;width:.16em;height:1em;border-radius:.08em;background:#E8FF47;margin:0 .07em;-webkit-animation:rrj-sound 600ms -800ms ease-in-out infinite alternate;animation:rrj-sound 600ms -800ms ease-in-out infinite alternate;-webkit-flex-shrink:0;flex-shrink:0}' +
        '.rrj-player__button i:nth-child(1){-webkit-animation-duration:620ms;animation-duration:620ms}' +
        '.rrj-player__button i:nth-child(2){-webkit-animation-duration:470ms;animation-duration:470ms}' +
        '.rrj-player__button i:nth-child(3){-webkit-animation-duration:540ms;animation-duration:540ms}' +
        '.rrj-player__button i:nth-child(4){-webkit-animation-duration:700ms;animation-duration:700ms}' +
        '.rrj-player__button i:nth-child(5){-webkit-animation-duration:520ms;animation-duration:520ms}' +
        '.rrj-player__button i:nth-child(6){-webkit-animation-duration:660ms;animation-duration:660ms}' +
        '.rrj-player__button i:nth-child(7){-webkit-animation-duration:580ms;animation-duration:580ms}' +
        '.rrj-player__button i:nth-child(n+8){-webkit-animation-duration:540ms;animation-duration:540ms}' +
        '.rrj-player__button i:nth-child(2n+9){-webkit-animation-duration:690ms;animation-duration:690ms}' +
        '.rrj-player__button i:nth-child(3n+10){-webkit-animation-duration:450ms;animation-duration:450ms}' +
        '.rrj-bars-2 .rrj-player__button,.rrj-bars-3 .rrj-player__button{width:1.6em}' +
        '.rrj-bars-2 .rrj-player__button i,.rrj-bars-3 .rrj-player__button i{width:.13em;margin:0 .045em}' +
        '.rrj-bars-2 .rrj-player__button i,.rrj-bars-6 .rrj-player__button i{-webkit-transform-origin:50% 100%;transform-origin:50% 100%;border-radius:.05em .05em 0 0}' +
        '.rrj-from-center.rrj-bars-1 .rrj-player__button i,.rrj-from-center.rrj-bars-2 .rrj-player__button i,.rrj-from-center.rrj-bars-3 .rrj-player__button i,.rrj-from-center.rrj-bars-6 .rrj-player__button i{-webkit-transform-origin:50% 50%;transform-origin:50% 50%;border-radius:.08em}' +
        '.rrj-from-bottom.rrj-bars-1 .rrj-player__button i,.rrj-from-bottom.rrj-bars-2 .rrj-player__button i,.rrj-from-bottom.rrj-bars-3 .rrj-player__button i,.rrj-from-bottom.rrj-bars-6 .rrj-player__button i{-webkit-transform-origin:50% 100%;transform-origin:50% 100%;border-radius:.05em .05em 0 0}' +
        '.rrj-from-top.rrj-bars-1 .rrj-player__button i,.rrj-from-top.rrj-bars-2 .rrj-player__button i,.rrj-from-top.rrj-bars-3 .rrj-player__button i,.rrj-from-top.rrj-bars-6 .rrj-player__button i{-webkit-transform-origin:50% 0;transform-origin:50% 0;border-radius:0 0 .05em .05em}' +
        '.rrj-bars-4 .rrj-player__button{width:1.9em}' +
        '.rrj-bars-4 .rrj-player__button i{width:.32em;height:.32em;margin:0 .03em;border-radius:50%;-webkit-animation-name:rrj-pulse;animation-name:rrj-pulse}' +
        '.rrj-bars-5 .rrj-player__button i{position:absolute;left:50%;top:50%;width:.4em;height:.4em;margin:-.2em 0 0 -.2em;border-radius:50%;-webkit-animation-name:rrj-pulse;animation-name:rrj-pulse}' +
        '.rrj-player.rrj-bars-5 .rrj-player__button i+i{box-sizing:border-box;width:.85em;height:.85em;margin:-.425em 0 0 -.425em;background:none;border:.09em solid #E8FF47;opacity:.75}' +
        '.rrj-player.rrj-bars-5 .rrj-player__button i+i+i{width:1.3em;height:1.3em;margin:-.65em 0 0 -.65em;opacity:.45}' +
        '.rrj-player.focus.rrj-bars-5 .rrj-player__button i+i{border-color:#111}' +
        '.rrj-player.stop .rrj-player__button,.rrj-player.loading .rrj-player__button{width:1.35em}' +
        '.rrj-bars-6:not(.rrj-player--float){position:relative}' +
        '.rrj-bars-6{overflow:hidden;box-sizing:border-box;min-height:-webkit-calc(1.75em + 2px);min-height:calc(1.75em + 2px)}' +
        '.rrj-bars-6.playing:not(.loading) .rrj-player__badge,.rrj-bars-6.playing:not(.loading) .rrj-player__name{position:relative;z-index:1}' +
        '.rrj-bars-6.playing:not(.loading) .rrj-player__name{margin-right:2.05em}' +
        '.rrj-bars-6.playing:not(.loading) .rrj-player__button{position:absolute;left:0;top:0;width:100%;height:100%;opacity:.4}' +
        '.rrj-bars-6.playing:not(.loading) .rrj-player__button i{-webkit-box-flex:1;-webkit-flex:1 1 0;flex:1 1 0;width:auto;height:100%;margin:0 .05em}' +
        '.rrj-player.focus.rrj-bars-6 .rrj-player__button{opacity:.25}' +
        '.rrj-player.focus.rrj-bars-6.stop .rrj-player__button,.rrj-player.focus.rrj-bars-6.loading .rrj-player__button{opacity:1}' +
        '.rrj-player.rrj-player--live .rrj-player__button i{-webkit-animation:none;animation:none}' +
        '.rrj-player.stop .rrj-player__button{border-radius:100%;border:.16em solid #E8FF47}' +
        '.rrj-player.stop .rrj-player__button i{display:none}' +
        '.rrj-player.stop .rrj-player__button:after{content:\"\";width:.4em;height:.4em;background:#E8FF47}' +
        '.rrj-player.loading .rrj-player__button:before{content:\"\";display:block;border-top:.16em solid #E8FF47;border-left:.16em solid transparent;border-right:.16em solid transparent;border-bottom:.16em solid transparent;animation:rrj-spin 1s linear infinite;width:.85em;height:.85em;border-radius:100%}' +
        '.rrj-player.loading .rrj-player__button i{display:none}' +
        '.rrj-player.focus{background:#E8FF47;color:#111;border-color:#E8FF47}' +
        '.rrj-player.focus .rrj-player__badge{background:#111;color:#E8FF47}' +
        '.rrj-player.focus .rrj-player__button{border-color:#111}' +
        '.rrj-player.focus .rrj-player__button i,.rrj-player.focus .rrj-player__button:after{background:#111}' +
        '.rrj-player.focus .rrj-player__button:before{border-top-color:#111}' +
        fontCss() +
      '</style>'
    );

    window.rr_jekovski_player = new player();
    window.rr_jekovski_player.renderFont();
    addSettings();

    // Lampa заново ставит заголовок при каждом открытии страницы
    Lampa.Listener.follow('activity', function (e) {
      if (e.type === 'start') window.rr_jekovski_player.renderTrack();
    });

    try {
      Lampa.Player.listener.follow('start', function () {
        if (window.rr_jekovski_player && window.rr_jekovski_player.stop) {
          window.rr_jekovski_player.stop();
        }
      });
    } catch (e) {}

    function mountUi() {
      if (!$('[data-action="rr-jekovski"]').length) {
        var button = $(
          '<li class="menu__item selector" data-action="rr-jekovski">' +
            '<div class="menu__ico">' +
            MENU_LOGO +
            '</div>' +
            '<div class="menu__text">' +
            MENU_TITLE +
            '</div>' +
            '</li>'
        );

        button.on('hover:enter', function () {
          Lampa.Activity.push({
            url: '',
            title: PAGE_TITLE,
            component: PLUGIN_ID,
            page: 1
          });
        });

        $('.menu .menu__list').eq(0).append(button);
      }

      if (!$('style.rrj-style-tag').length) {
        var style = Lampa.Template.get('rrj_style', {}, true);
        $(style).addClass('rrj-style-tag');
        $('body').append(style);
      }

      window.rr_jekovski_player.create();
    }

    if (window.appready) mountUi();
    else {
      Lampa.Listener.follow('app', function (e) {
        if (e.type == 'ready') mountUi();
      });
    }
  }

  if (!window[PLUGIN_ID]) startPlugin();
})();
