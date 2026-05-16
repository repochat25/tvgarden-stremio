const express = require('express');
const app = express();

const STREAMS_URL = 'https://iptv-org.github.io/api/streams.json';
const CHANNELS_URL = 'https://iptv-org.github.io/api/channels.json';
const COUNTRIES_URL = 'https://iptv-org.github.io/api/countries.json';

let channelCache = null;
let streamCache = null;
let countryCache = null;

async function getChannels() {
  if (!channelCache) {
    console.log('Fetching channels...');
    const res = await fetch(CHANNELS_URL);
    channelCache = await res.json();
    console.log(`Loaded ${channelCache.length} channels`);
  }
  return channelCache;
}

async function getStreams() {
  if (!streamCache) {
    console.log('Fetching streams...');
    const res = await fetch(STREAMS_URL);
    streamCache = await res.json();
    console.log(`Loaded ${streamCache.length} streams`);
  }
  return streamCache;
}

async function getCountries() {
  if (!countryCache) {
    console.log('Fetching countries...');
    const res = await fetch(COUNTRIES_URL);
    countryCache = await res.json();
    console.log(`Loaded ${countryCache.length} countries`);
  }
  return countryCache;
}

const manifest = {
  id: 'com.tvgarden.iptv',
  version: '1.0.0',
  name: 'TV Garden',
  description: 'Live TV channels from around the world',
  resources: ['catalog', 'stream', 'meta'],
  types: ['tv'],
  catalogs: [
    {
      type: 'tv',
      id: 'tvgarden-all',
      name: 'TV Garden - World TV',
      extra: [
        {
          name: 'genre',
          isRequired: false,
          options: []
        },
        {
          name: 'search',
          isRequired: false
        }
      ]
    }
  ],
  idPrefixes: ['tvgarden-']
};

async function init() {
  const [channels, streams, countries] = await Promise.all([
    getChannels(),
    getStreams(),
    getCountries()
  ]);

  const activeIds = new Set(streams.map(s => s.channel));
  const activeChannels = channels.filter(ch => activeIds.has(ch.id) && !ch.is_nsfw);
  const usedCountryCodes = new Set(activeChannels.map(ch => ch.country));

  const countryOptions = countries
    .filter(c => usedCountryCodes.has(c.code))
    .map(c => c.name)
    .sort();

  manifest.catalogs[0].extra[0].options = ['All Countries', ...countryOptions];
  console.log(`Built country list with ${countryOptions.length} countries`);
}

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json');
  next();
});

app.get('/manifest.json', (req, res) => {
  res.json(manifest);
});

async function handleCatalog(req, res) {
  try {
    const channels = await getChannels();
    const streams = await getStreams();
    const countries = await getCountries();

    const activeIds = new Set(streams.map(s => s.channel));
    let filtered = channels.filter(ch => activeIds.has(ch.id) && !ch.is_nsfw);

    const extraStr = req.params.extra || '';
    const extraParams = {};
    extraStr.split('&').forEach(part => {
      const [key, val] = part.split('=');
      if (key && val) extraParams[key] = decodeURIComponent(val);
    });

    const genre = extraParams.genre || req.query.genre;
    if (genre && genre !== 'All Countries') {
      const country = countries.find(c => c.name === genre);
      if (country) {
        filtered = filtered.filter(ch => ch.country === country.code);
      }
    }

    const search = extraParams.search || req.query.search;
    if (search) {
      const q = search.toLowerCase();
      filtered = filtered.filter(ch => ch.name.toLowerCase().includes(q));
    }

    const metas = filtered.map(ch => ({
      id: `tvgarden-${ch.id}`,
      type: 'tv',
      name: ch.name,
      poster: ch.logo,
      background: ch.logo,
      genres: [ch.country, ...(ch.categories || [])],
      description: `Live TV from ${ch.country}`
    }));

    res.json({ metas });
  } catch (e) {
    console.error(e);
    res.json({ metas: [] });
  }
}

app.get('/catalog/tv/tvgarden-all.json', async (req, res) => handleCatalog(req, res));
app.get('/catalog/tv/tvgarden-all/:extra.json', async (req, res) => handleCatalog(req, res));

app.get('/meta/tv/:id.json', async (req, res) => {
  try {
    const channelId = req.params.id.replace('tvgarden-', '');
    const channels = await getChannels();
    const ch = channels.find(c => c.id === channelId);
    if (!ch) return res.json({ meta: null });

    res.json({
      meta: {
        id: req.params.id,
        type: 'tv',
        name: ch.name,
        poster: ch.logo,
        description: `Live: ${ch.name} (${ch.country})`
      }
    });
  } catch (e) {
    res.json({ meta: null });
  }
});

app.get('/stream/tv/:id.json', async (req, res) => {
  try {
    const channelId = req.params.id.replace('tvgarden-', '');
    const streams = await getStreams();

    const channelStreams = streams
      .filter(s => s.channel === channelId)
      .map(s => ({
        title: 'Live',
        url: s.url,
        behaviorHints: { notWebReady: false }
      }));

    res.json({ streams: channelStreams });
  } catch (e) {
    res.json({ streams: [] });
  }
});

init().then(() => {
  app.listen(7000, () => {
    console.log('TV Garden addon running at http://localhost:7000/manifest.json');
  });
}).catch(err => {
  console.error('Failed to initialize:', err);
  process.exit(1);
});