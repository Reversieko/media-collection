/**
 * Демо-данные для локального просмотра и тестирования.
 * Обложки сгенерированы как встроенные SVG Data URI, чтобы всегда
 * открываться быстро и без ошибок даже без интернета.
 */
(function () {
  function makePoster(title, subtitle, palette) {
    const [bgTop, bgBottom, accent, orb] = palette;
    const safeTitle = String(title)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const safeSub = String(subtitle)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const words = safeTitle.split(' ');
    const lines = [];
    let current = '';
    for (const w of words) {
      if ((current + ' ' + w).trim().length > 15 && current) {
        lines.push(current);
        current = w;
      } else {
        current = (current + ' ' + w).trim();
      }
    }
    if (current) lines.push(current);

    const textYStart = 370 - (lines.length - 1) * 26;
    const titleTspans = lines
      .map(
        (line, idx) =>
          `<tspan x="36" dy="${idx === 0 ? 0 : 34}">${line}</tspan>`
      )
      .join('');

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600" width="400" height="600">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0.8" y2="1">
      <stop offset="0%" stop-color="${bgTop}"/>
      <stop offset="100%" stop-color="${bgBottom}"/>
    </linearGradient>
    <radialGradient id="o" cx="50%" cy="38%" r="45%">
      <stop offset="0%" stop-color="${orb}" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="${orb}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="400" height="600" fill="url(#g)"/>
  <circle cx="230" cy="210" r="180" fill="url(#o)"/>
  <circle cx="95" cy="120" r="64" fill="${accent}" fill-opacity="0.16"/>
  <path d="M 36 48 H 124" stroke="${accent}" stroke-width="3" stroke-linecap="round" opacity="0.85"/>
  <text x="36" y="82" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-size="14" font-weight="600" letter-spacing="2.2" fill="${accent}" opacity="0.95">${safeSub.toUpperCase()}</text>
  <rect x="36" y="138" width="328" height="170" rx="22" fill="#FFFFFF" fill-opacity="0.08" stroke="#FFFFFF" stroke-opacity="0.18"/>
  <circle cx="200" cy="223" r="46" fill="${accent}" fill-opacity="0.22"/>
  <circle cx="200" cy="223" r="22" fill="#FFFFFF" fill-opacity="0.9"/>
  <text x="36" y="${textYStart}" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-size="30" font-weight="700" fill="#FFFFFF">${titleTspans}</text>
  <rect x="36" y="534" width="74" height="6" rx="3" fill="${accent}"/>
</svg>`;

    return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
  }

  const now = Date.now();
  const day = 86400000;

  window.DEMO_ITEMS = [
    {
      id: 'demo-1',
      title: 'Разделение',
      type: 'series',
      year: 2022,
      country: 'США',
      genres: ['Триллер', 'Фантастика', 'Драма'],
      status: 'watched',
      rating: 9,
      poster_url: makePoster('Разделение', 'Сериал • 2022', ['#0C4A6E', '#1E3A8A', '#7DD3FC', '#38BDF8']),
      summary:
        'Сотрудники корпорации Lumon проходят процедуру «разделения», отделяющую рабочие воспоминания от личных. Но постепенно грань между двумя жизнями начинает рушиться.',
      comment:
        'Стерильная картинка и невероятное напряжение. Финал первого сезона смотрел на одном дыхании!',
      created_at: new Date(now - 1 * day).toISOString(),
      updated_at: new Date(now - 1 * day).toISOString()
    },
    {
      id: 'demo-2',
      title: 'Интерстеллар',
      type: 'movie',
      year: 2014,
      country: 'США',
      genres: ['Фантастика', 'Приключения', 'Драма'],
      status: 'watched',
      rating: 10,
      poster_url: makePoster('Интерстеллар', 'Фильм • 2014', ['#0F172A', '#1D4ED8', '#93C5FD', '#60A5FA']),
      summary:
        'Когда Земля оказывается на грани гибели, команда исследователей отправляется сквозь червоточину в поисках нового дома для человечества.',
      comment:
        'Музыка Циммера и сцена с волнами на планете Миллер до сих пор пробирают до мурашек.',
      created_at: new Date(now - 2 * day).toISOString(),
      updated_at: new Date(now - 2 * day).toISOString()
    },
    {
      id: 'demo-3',
      title: 'Аркейн',
      type: 'cartoon',
      year: 2021,
      country: 'США',
      genres: ['Анимация', 'Фэнтези', 'Драма'],
      status: 'watched',
      rating: 10,
      poster_url: makePoster('Аркейн', 'Мультфильм • 2021', ['#1E1B4B', '#0284C7', '#67E8F9', '#38BDF8']),
      summary:
        'История двух сестёр, оказавшихся по разные стороны баррикад между технологичным Пилтовером и мрачным подземным Зауном.',
      comment:
        'Каждый кадр можно ставить на обои. Даже не играя в LoL, история цепляет невероятно.',
      created_at: new Date(now - 3 * day).toISOString(),
      updated_at: new Date(now - 3 * day).toISOString()
    },
    {
      id: 'demo-4',
      title: 'Укрытие',
      type: 'series',
      year: 2023,
      country: 'США',
      genres: ['Фантастика', 'Детектив'],
      status: 'watching',
      rating: 8,
      poster_url: makePoster('Укрытие', 'Сериал • 2023', ['#164E63', '#0F172A', '#38BDF8', '#7DD3FC']),
      summary:
        'Десять тысяч человек живут в гигантском подземном бункере, веря, что воздух снаружи смертельно ядовит. Но несколько жителей начинают искать правду.',
      comment:
        'Сейчас на середине второго сезона — атмосфера клаустрофобии и тайн держит отлично.',
      created_at: new Date(now - 4 * day).toISOString(),
      updated_at: new Date(now - 4 * day).toISOString()
    },
    {
      id: 'demo-5',
      title: 'Унесённые призраками',
      type: 'cartoon',
      year: 2001,
      country: 'Япония',
      genres: ['Аниме', 'Фэнтези', 'Приключения'],
      status: 'watched',
      rating: 10,
      poster_url: makePoster('Унесённые призраками', 'Мультфильм • 2001', ['#0369A1', '#0F766E', '#BAE6FD', '#38BDF8']),
      summary:
        'Десятилетняя Тихиро попадает в загадочный мир духов и должна спасти своих родителей, превращённых в свиней.',
      comment:
        'Самый уютный и волшебный мультфильм Миядзаки. Пересматриваю раз в пару лет.',
      created_at: new Date(now - 5 * day).toISOString(),
      updated_at: new Date(now - 5 * day).toISOString()
    },
    {
      id: 'demo-6',
      title: 'Дюна: Часть вторая',
      type: 'movie',
      year: 2024,
      country: 'США',
      genres: ['Фантастика', 'Эпик'],
      status: 'watched',
      rating: 9,
      poster_url: makePoster('Дюна: Часть вторая', 'Фильм • 2024', ['#0C4A6E', '#7C2D12', '#7DD3FC', '#FDBA74']),
      summary:
        'Пол Атрейдес объединяется с фременами на Арракисе, чтобы отомстить за гибель своей семьи и предотвратить грядущую войну.',
      comment:
        'Масштаб, звук и визуал — чистый восторг. Надо пересмотреть обе части подряд.',
      created_at: new Date(now - 6 * day).toISOString(),
      updated_at: new Date(now - 6 * day).toISOString()
    },
    {
      id: 'demo-7',
      title: 'Медведь',
      type: 'series',
      year: 2022,
      country: 'США',
      genres: ['Драма', 'Комедия'],
      status: 'planned',
      rating: null,
      poster_url: makePoster('Медведь', 'Сериал • 2022', ['#075985', '#1E293B', '#60A5FA', '#93C5FD']),
      summary:
        'Молодой шеф-повар из высокой кухни возвращается в Чикаго, чтобы спасти от банкротства семейную закусочную.',
      comment:
        'Все хвалят за динамику и диалоги. Запланировал на ближайшие выходные.',
      created_at: new Date(now - 7 * day).toISOString(),
      updated_at: new Date(now - 7 * day).toISOString()
    },
    {
      id: 'demo-8',
      title: 'Дикий робот',
      type: 'cartoon',
      year: 2024,
      country: 'США',
      genres: ['Анимация', 'Фантастика', 'Семейный'],
      status: 'watched',
      rating: 9,
      poster_url: makePoster('Дикий робот', 'Мультфильм • 2024', ['#0284C7', '#065F46', '#A7F3D0', '#7DD3FC']),
      summary:
        'Робот Роз терпит крушение на необитаемом острове и учится жить среди диких животных, становясь приёмной матерью для маленького гусёнка.',
      comment:
        'Очень добрый и красивый мультфильм, местами прямо до слёз.',
      created_at: new Date(now - 8 * day).toISOString(),
      updated_at: new Date(now - 8 * day).toISOString()
    }
  ];
})();
