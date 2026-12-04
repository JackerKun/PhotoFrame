/**
 * Instant paper presets, in millimetres. The last two entries specify the
 * opening's left and top edges. Release references: docs/instant-paper.md.
 */
window.InstantFrames = (() => {
  const formats = {
    classic: ['i-Type / 600 / SX-70', 88, 107, 79, 79, 4.5, 5],
    go: ['Go', 53.9, 66.6, 47, 46, 3.45, 4],
    spectra: ['Spectra', 103, 101, 90, 73, 6.5, 6],
    '8x10': ['8×10', 215, 325, 190, 241, 12.5, 13],
    mini: ['Mini', 54, 86, 46, 62, 4, 6],
    square: ['Square', 72, 86, 62, 62, 5, 5],
    wide: ['Wide', 108, 86, 99, 62, 4.5, 6],
  };
  const instax = 'instax';
  const polaroid = 'polaroid';
  const white = '#FFFFFF';
  const black = '#181719';
  const rainbow = ['#F3848F', '#F7B27A', '#FFE7A0', '#BBDDB2', '#83CDE4', '#B1A5DF', '#EBA8D0'];
  const pastel = ['#FFDBC9', '#F9ECAF', '#CBE8D6', '#BFDDF2', '#DDCAEF'];
  const gold = ['#9B6B30', '#EBC981', '#C09048', '#F4DC9B'];
  const gray = ['#D9DBDA', '#AFB2B3', '#74777D', '#E6E5E0'];
  const blue = ['#B5DBF1', '#5B9BC2', '#DFEFF9', '#7998C7'];
  const star = ['#FFDA8C', '#EAA7C7', '#89CBDC', '#CBD0EF'];

  // The artwork uses representative, locally drawn paper colors and motifs.
  const instaxMini = [
    ['black', '纯黑', 'Black', black],
    ['sky-blue', '天空蓝', 'Sky Blue', '#9ECDEB'],
    ['lavender', '柔薰衣草', 'Soft Lavender', '#D5C5E8'],
    ['pink-lemonade', '粉红柠檬水', 'Pink Lemonade', '#F6BCCE'],
    ['stone-gray', '石灰银', 'Stone Gray', '#ADADAB', 'metal', gray],
    ['rainbow', '彩虹', 'Rainbow', rainbow[0], 'gradient', rainbow],
    ...[
      ['pink', '粉', '#F6CADC'], ['peach', '桃', '#FAD7C9'], ['lemon', '黄', '#F7E9AF'],
      ['mint', '薄荷', '#CAE6D6'], ['blue', '蓝', '#C0DFF0'], ['lavender', '紫', '#D9C9ED'],
      ['rose', '玫粉', '#EAB8D4'], ['cream', '奶油', '#F6EBD1'], ['aqua', '冰青', '#BEE4E5'], ['lilac', '淡丁香', '#E6D6ED'],
    ].map(([id, label, color]) => [`macaron-${id}`, `马卡龙 · ${label}`, 'Macaron', color]),
    ['pastel-galaxy', '粉彩银河', 'Pastel Galaxy', '#E3D0F1', 'galaxy', pastel],
    ['soft-glitter', '柔光细闪', 'Soft Glitter', '#F9E6DD', 'glitter', ['#CAAB96', '#FFFFFF', '#EABADE']],
    ['sprinkles', '糖粒', 'Sprinkles', '#FFF1F2', 'sprinkles', rainbow],
    ['confetti', '彩屑', 'Confetti', '#FAF7F4', 'confetti', rainbow],
    ['candy-pop', '糖果圆点', 'Candy Pop', white, 'dots', ['#F0709A', '#81CECA', '#F2CD53', '#AA9FCC']],
    ['shiny-star', '闪亮星星', 'Shiny Star', '#FCF7FC', 'stars', star],
    ['mermaid-tail', '人鱼尾', 'Mermaid Tail', '#AEA0E0', 'scales', ['#A7D8DD', '#AEB1E3', '#DFC6E8']],
    ['blue-marble', '蓝色大理石', 'Blue Marble', '#DBEBF3', 'marble', ['#FFFFFF', '#8AAEC8', '#B8D3E4']],
    ['stained-glass', '彩色玻璃', 'Stained Glass', '#FCDEC1', 'glass', rainbow],
    ['spray-art', '喷漆艺术', 'Spray Art', '#F6E6EF', 'spray', ['#F076A8', '#FFD775', '#65CFE1', '#9B80D6']],
    ['heart-sketch', '手绘爱心', 'Heart Sketch', white, 'hearts', ['#EA93A5', '#C96F87']],
    ['stripe', '彩色条纹', 'Stripe', '#F9F0F1', 'stripes', rainbow],
    ['airmail', '航空信封', 'Airmail', '#FFFEF5', 'airmail', ['#CE4D52', '#437BB1']],
    ['comic', '漫画格', 'Comic', '#FFFDEA', 'comic', ['#FFDE4E', '#F58DA7', '#6DC5DA', '#22232A']],
    ['contact-sheet', '底片接触印样', 'Contact Sheet', '#222126', 'contact', ['#F3BF75']],
    ['photo-slide', '幻灯片', 'Photo Slide', '#EDEBE6', 'slide', ['#C8BEB0', '#505054']],
    ['hello-kitty', 'Hello Kitty · 蝴蝶结', 'Sanrio Hello Kitty', '#FBE0EC', 'bows', ['#E45B84', '#FEF0F8'], 'reference'],
    ['kiki-lala', '双子星 · 粉彩星', 'Sanrio Kiki & Lala Little Twin Stars', '#E7E6FA', 'stars', rainbow, 'reference'],
    ['rilakkuma', '轻松熊 · 奶油花点', 'Rilakkuma', '#FFF0CB', 'flowers', ['#B67D58', '#E99CB5', '#FEFBED'], 'reference'],
    ['gudetama', '蛋黄哥 · 奶黄', 'Sanrio Gudetama', '#FCF7DC', 'dots', ['#F3BE45', '#FFDF84'], 'reference'],
    ['winnie', '小熊维尼 · 蜂蜜花园', 'Disney Winnie the Pooh', '#FFF1C6', 'flowers', ['#DCA94C', '#C5BD7C', '#E8897C'], 'reference'],
    ['mickey', '米奇 · 红黑圆点', 'Disney Mickey Mouse', '#FFEFDD', 'dots', ['#CD4146', '#2D292E', '#DEA25F'], 'reference'],
    ['alice', '爱丽丝 · 糖果花纹', 'Disney Alice in Wonderland', '#FCEDE7', 'flowers', ['#96A9D5', '#C47DB0', '#F4BD71'], 'reference'],
    ['stitch', '史迪奇 · 海岛蓝', 'Disney Stitch Lilo', '#C5E4F4', 'leaves', ['#3F85B4', '#558C80', '#F4BD9E'], 'reference'],
    ['toy-story', '玩具总动员 · 云朵色', 'Disney Pixar Toy Story', '#B0D7EF', 'comic', ['#E7EDEC', '#CFDD71', '#82ABCC', '#E1AC67'], 'reference'],
    ['monsters-university', '怪兽大学 · 蓝绿', 'Disney Pixar Monsters University', '#DDEDA9', 'dots', ['#48A9BA', '#81BB82', '#8E89C7'], 'reference'],
    ['duffy', '达菲与好友 · 蓝粉', 'Disney Duffy ShellieMay Gelatoni Hong Kong', '#E9F2F7', 'bows', ['#BD98A2', '#8CAFC8', '#D8BA9F'], 'reference'],
    ['pixar', '皮克斯 · 彩色拼块', 'Disney Pixar', '#C1DAE6', 'glass', ['#F3B477', '#94B5CD', '#E87169', '#FEDB78'], 'reference'],
    ['princess', '迪士尼公主 · 粉彩', 'Disney Princess', '#FBE9F6', 'stars', ['#B5A7E9', '#F0A8CD', '#B4DCE5'], 'reference'],
    ['frozen', '冰雪奇缘 II · 冰蓝', 'Disney Frozen 2', '#BFD9EF', 'stars', ['#FEFBF4', '#9E92D5', '#DDEFF6'], 'reference'],
    ['minions', '小黄人 · 黄蓝', 'Illumination Minion Minions', '#FFDB58', 'comic', ['#447AAD', '#FFDC50', '#31363B'], 'reference'],
  ];

  const instaxSquare = [
    ['black', '纯黑', 'Black', black],
    ['rainbow', '彩虹', 'Rainbow', rainbow[0], 'gradient', rainbow],
    ['sunset', '落日渐变', 'Sunset', '#FFB56C', 'gradient', ['#7E78BA', '#D994B4', '#F39E8B', '#F7C47C']],
    ['star-illumination', '星光', 'Star-illumination', '#161B29', 'galaxy', ['#B1A5F3', '#E7A4D7', '#83AEDF', '#FFFFFF']],
    ['white-marble', '白色大理石', 'White Marble', '#F7F6F2', 'marble', ['#C5C2BD', '#FDFBF5', '#DBD8D4']],
  ];

  const classic = [
    ['black', '哑黑', 'Matte Black Frame i-Type 600 SX-70', black],
    ['color-red', '纯色 · 红', 'Color Frames Red', '#DB3D43'],
    ['color-orange', '纯色 · 橙', 'Color Frames Orange', '#F27740'],
    ['color-yellow', '纯色 · 黄', 'Color Frames Yellow', '#F4CD50'],
    ['color-green', '纯色 · 绿', 'Color Frames Green', '#56AB75'],
    ['color-blue', '纯色 · 蓝', 'Color Frames Blue', '#5999CE'],
    ['color-indigo', '纯色 · 靛蓝', 'Color Frames Indigo', '#4B72B6'],
    ['color-violet', '纯色 · 紫', 'Color Frames Violet', '#9B79BE'],
    ['color-pink', '纯色 · 粉', 'Color Frames Pink', '#EB829D'],
    ['monochrome-light', '灰阶 · 浅灰', 'Monochrome Frames 600 Gray Grey', '#BBBBB9'],
    ['monochrome-mid', '灰阶 · 中灰', 'Monochrome Frames 600 Gray Grey', '#808180'],
    ['monochrome-dark', '灰阶 · 深灰', 'Monochrome Frames 600 Gray Grey', '#494A4A'],
    ['golden-moments', '金色时刻', 'Golden Moments i-Type Metallic Gold', gold[1], 'metal', gold],
    ['gold', '复古金', 'Gold Frame 600', '#CBA35D', 'metal', ['#A88142', '#E8CE8D', '#CBA35D']],
    ['gold-dust', '黑底金尘', 'Gold Dust 600', black, 'dust', ['#D4A15C', '#F4D79A']],
    ['silver', '银箔', 'Silver Frame 600 Impossible', '#D0D1D3', 'metal', gray],
    ['rose-gold', '玫瑰金', 'Rose Gold Frame i-Type', '#CB9186', 'metal', ['#9F655F', '#E9BDB1', '#BC847C', '#F0C9B8']],
    ['metallic-spectrum', '金属光谱', 'Metallic Spectrum i-Type', '#93A0D2', 'metal', ['#9B87CB', '#E5AAD0', '#F7CB9D', '#A6D8CD', '#7E9EC7']],
    ['metallic-600', '彩色金属箔', 'Metallic Frame 600 Impossible', '#8CC2BB', 'metal', ['#477C75', '#BFE5D9', '#7EB5A7']],
    ['metallic-blue', '金属蓝', 'Metallic Frame 600 Impossible', '#80A8CD', 'metal', ['#34648A', '#A7CEE9', '#658AAF']],
    ['metallic-pink', '金属粉', 'Metallic Frame 600 Impossible', '#D29AAE', 'metal', ['#90556E', '#F0CBD9', '#BD8299']],
    ['metallic-purple', '金属紫', 'Metallic Frame 600 Impossible', '#A295CB', 'metal', ['#695588', '#D9C8ED', '#8F7FB7']],
    ['pastels', '冰淇淋粉彩', 'Ice Cream Pastels 600', '#F2D7E7'],
    ['summer-blues', '夏日蓝', 'Summer Blues i-Type', '#78ADDA'],
    ['summer-blues-pale', '夏日蓝 · 浅蓝', 'Summer Blues i-Type', blue[0]],
    ['summer-haze', '夏日余晖', 'Summer Haze 600', '#F2946A'],
    ['summer-fruits', '夏日果色', 'Summer Fruits 600', '#C9E26C'],
    ['festive-red', '节庆红', 'Festive Red 600', '#A5212D'],
    ['metallic-red', '金属红', 'Metallic Red Frame 600', '#B52C36', 'metal', ['#7A212E', '#E37575', '#AC2D3E', '#D65D5B']],
    ['camo', '野地迷彩', 'Camo i-Type Camouflage', '#9A9E76', 'camo', ['#B8B697', '#6D7654', '#4B4C39']],
    ['tropics', '热带叶纹', 'Tropics 600 i-Type', '#FFF4D6', 'leaves', ['#39856D', '#739A62', '#E9A478', '#253E35']],
    ['pantone', '蜜桃柔雾', 'Pantone Peach Fuzz 2024 i-Type', '#FFBE98'],
    ['round', '白框圆窗', 'Round Frame 600', white, 'solid', [], 'round'],
    ['round-black', '黑框圆窗', 'Round Black Frame Impossible 600', '#1F2022', 'solid', [], 'round'],
    ['round-gold', '金环圆窗', 'Gold Round Frame Impossible 600', white, 'ring', gold, 'round'],
    ['round-silver', '银环圆窗', 'Silver Round Frame Impossible 600', white, 'ring', gray, 'round'],
    ...[
      ['red', '红', '#D64446'], ['orange', '橙', '#F09249'], ['yellow', '黄', '#F2CB4D'],
      ['green', '绿', '#73A761'], ['light-blue', '浅蓝', '#9BD4E6'], ['blue', '蓝', '#426A9E'],
      ['lilac', '淡紫', '#C6B0D5'], ['purple', '紫', '#8B65A0'],
    ].map(([id, label, color]) => [`round-${id}`, `彩色圆窗 · ${label}`, 'Round Color Frame 600 Impossible', color, 'solid', [], 'round']),
    ['retinex', 'Retinex · 彩色圆窗', 'Round Frame Retinex i-Type', '#EAC9A7', 'retinex', ['#A64336', '#194B66', '#ECCC62', '#57816D', '#2A2734'], 'round'],
    ['opening', '开幕纪念 · 彩条', 'Opening Edition 600', '#FFF9F2', 'ribbon', ['#E54043', '#F68F34', '#FDD34F', '#67A85B', '#3F87C3'], 'reference'],
    ['barbie', 'Barbie · 花边', 'Barbie 600 Drawable Instant', '#FDF5FC', 'flowers', ['#E572B7', '#A779C5', '#ACCF6A'], 'reference'],
    ['mickey', '米奇 90 周年 · 波点', 'Mickey 90th Anniversary 600 Disney', '#E53F48', 'dots', ['#FFF1D9', '#26242B'], 'reference'],
    ['peanuts', '史努比 · 花生漫画', 'Peanuts Snoopy Woodstock i-Type', '#FDF5DD', 'comic', ['#8FBC76', '#F8DC5C', '#91CEE6', '#252833'], 'reference'],
    ['stranger-things', '怪奇物语 · 复古霓虹', 'Stranger Things i-Type', '#1C1930', 'ribbon', ['#552036', '#B12D48', '#EC5262', '#F6A25A'], 'reference'],
    ['mandalorian', '曼达洛人 · 沙漠光谱', 'Star Wars The Mandalorian i-Type', '#3B3330', 'ribbon', ['#D7B57E', '#AC774D', '#7B5C4B'], 'reference'],
    ['keith-haring', 'Keith Haring · 红黑线绘', 'Keith Haring i-Type', '#E5484C', 'doodle', ['#1C1B1D', '#F4E7DC'], 'reference'],
    ['bowie', 'David Bowie · 舞台闪电', 'David Bowie i-Type', '#F2EEE6', 'bolts', ['#E34F45', '#39658E'], 'reference'],
    ['basquiat', 'Basquiat · 涂绘', 'Jean-Michel Basquiat i-Type', '#E5A45F', 'doodle', ['#DC573D', '#2E2D2D', '#F2DC9B', '#477F93'], 'reference'],
    ['moma', 'MoMA · 波普拼色', 'MoMA i-Type', '#F8DF44', 'glass', ['#1359AD', '#F25F50', '#F4F1E5', '#F8DF44'], 'reference'],
    ['thrasher', 'Thrasher · 滑板火焰', 'Thrasher i-Type', '#242220', 'flames', ['#E4402B', '#FF9B27', '#FBE188'], 'reference'],
    ['pokemon', '宝可梦 · 彩色图块', 'Pokémon Pokemon i-Type', '#F8DA60', 'comic', ['#6CBAD8', '#EC929E', '#F8DA60', '#333342'], 'reference'],
  ];

  function polaroidTextStyle(color) {
    const [r, g, b] = color.slice(1).match(/../g).map(hex => parseInt(hex, 16));
    const light = r * .2126 + g * .7152 + b * .0722 > 120;
    return {
      enabled: true,
      titleTemplate: '{location}',
      subtitleTemplate: '{camera} / {film} · {date}',
      titleFont: 'Georgia',
      subtitleFont: 'system-ui',
      titleFontSize: .026,
      subtitleFontSize: .017,
      fontColor: light ? '#1A1A1A' : '#FFFFFF',
      textAlign: 'center',
    };
  }

  function makePreset(category, format, entry) {
    const [key, name, edition, color = white, pattern = 'solid', palette = [], detail] = entry;
    const [label, width, height, photoW, photoH, left, top] = formats[format];
    const role = category === polaroid ? '宝丽来 宝丽莱 Polaroid' : '拍立得 富士 Fujifilm Instax';
    const short = Math.min(photoW, photoH);
    const prefix = category === polaroid ? 'polaroid-' : 'instax-';
    const formatId = format === 'square' ? 'sq' : format;
    const id = prefix + (key === 'white' ? formatId : `${formatId}-${key}`);
    return {
      id, name, category, instantFormat: format, edition, autoMatch: false,
      searchTerms: `${role} ${label} ${format} ${edition}`,
      thumb: { photoRatio: photoW / photoH, orientation: photoW === photoH ? 'square' : photoW > photoH ? 'landscape' : 'portrait' },
      border: {
        top: top / short, bottom: (height - top - photoH) / short,
        left: left / short, right: (width - left - photoW) / short,
        color, radius: 0, instant: { pattern, palette, opening: detail === 'round' ? 'round' : 'rectangle' },
      },
      infoBar: category === polaroid ? polaroidTextStyle(color) : { enabled: false },
      output: { format: 'jpeg', quality: 95, longEdge: 3000 },
      isCustom: false,
      ...(detail === 'reference' ? { licensedReference: true } : {}),
    };
  }

  const presets = [
    makePreset(polaroid, 'classic', ['white', '经典白框', 'Classic White i-Type / 600 / SX-70', '#FAF8F4']),
    ...classic.map(entry => makePreset(polaroid, 'classic', entry)),
    ...[
      ['white', 'Go · 白框', 'Go White Frame'],
      ['black', 'Go · 黑框', 'Go Black Frame', black],
      ['gradient-warm', 'Go · 暖色渐变', 'Go Color Gradient Frames', '#FFB975', 'gradient', ['#EF7790', '#FFB975', '#FFE79C']],
      ['gradient-cool', 'Go · 冷色渐变', 'Go Color Gradient Frames', '#80C1E6', 'gradient', ['#C8A5D9', '#80C1E6', '#B6EBDA']],
    ].map(entry => makePreset(polaroid, 'go', entry)),
    makePreset(polaroid, 'spectra', ['white', 'Spectra · 白框', 'Spectra Image 1200 White Frame']),
    makePreset(polaroid, 'spectra', ['lines', 'Spectra · 灰线', 'Spectra PZ600 Silver Shade', '#F8F7F1', 'slide', ['#C3C3C3', '#A0A09D']]),
    makePreset(polaroid, '8x10', ['silver', '8×10 · 银框', '8x10 Silver Frame', '#C7C9CA', 'metal', gray]),
    makePreset(instax, 'mini', ['white', 'Mini · 白框', 'Mini White']),
    ...instaxMini.map(entry => makePreset(instax, 'mini', entry)),
    makePreset(instax, 'square', ['white', 'Square · 白框', 'Square White SQ']),
    ...instaxSquare.map(entry => makePreset(instax, 'square', entry)),
    ...[
      ['white', 'Wide · 白框', 'Wide White'],
      ['black', 'Wide · 黑框', 'Wide Black', black],
      ['brushed-metallics', 'Wide · 拉丝金属', 'Brushed Metallics', '#B2A393', 'brushed', ['#776E6C', '#B2A393', '#E2D3B9', '#AFA7A1']],
    ].map(entry => makePreset(instax, 'wide', entry)),
  ];

  const patternedThumbs = new WeakMap();

  function paint(ctx, width, height, { instant, color }, opening) {
    const { pattern, palette } = instant;
    if (pattern === 'solid' || !palette?.length) return;
    const scale = Math.min(width, height) / 100;
    const w = width / scale;
    const h = height / scale;
    let seed = 8191;
    const random = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const ink = i => palette[i % palette.length];
    const circle = (x, y, r) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };
    const wash = (colors, x = w, y = h) => {
      const gradient = ctx.createLinearGradient(0, 0, x, y);
      colors.forEach((color, i) => gradient.addColorStop(i / Math.max(1, colors.length - 1), color));
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    };
    const scatter = (count, mark) => {
      for (let i = 0; i < count; i++) {
        const x = random() * w;
        const y = random() * h;
        ctx.fillStyle = ctx.strokeStyle = ink(i);
        ctx.save();
        ctx.translate(x, y);
        mark(i, x, y);
        ctx.restore();
      }
    };
    const starShape = r => {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const angle = i * Math.PI / 5 - Math.PI / 2;
        const length = i % 2 ? r * .37 : r;
        const x = Math.cos(angle) * length;
        const y = Math.sin(angle) * length;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    };

    ctx.save();
    ctx.scale(scale, scale);
    if (pattern === 'ring' && opening) {
      const gradient = ctx.createLinearGradient(0, 0, w, h);
      palette.forEach((tone, i) => gradient.addColorStop(i / (palette.length - 1), tone));
      ctx.fillStyle = gradient;
      circle(opening.x / scale, opening.y / scale, opening.radius / scale + 4);
    } else if (pattern === 'gradient' || pattern === 'metal' || pattern === 'brushed') {
      wash(palette, pattern === 'brushed' ? 0 : w, h);
      if (pattern === 'brushed') {
        for (let y = 0; y < h; y += .45) {
          ctx.fillStyle = y % 2 < 1 ? '#FFFFFF' : '#322A24';
          ctx.globalAlpha = random() * .17;
          ctx.fillRect(0, y, w, .17);
        }
      }
    } else if (pattern === 'dots' || pattern === 'stars' || pattern === 'galaxy' || pattern === 'glitter' || pattern === 'dust') {
      scatter(pattern === 'glitter' || pattern === 'dust' ? 430 : 125, (_, x, y) => {
        if (pattern === 'dust' && y < h * (.43 + random() * .57)) return;
        ctx.globalAlpha = .4 + random() * .6;
        if (pattern === 'stars' || (pattern === 'galaxy' && random() < .17)) starShape(.8 + random() * 2.1);
        else circle(0, 0, pattern === 'dots' ? 1.4 + random() * 1.8 : .22 + random() * 1.0);
      });
    } else if (pattern === 'confetti' || pattern === 'sprinkles' || pattern === 'spray') {
      scatter(pattern === 'spray' ? 300 : 160, () => {
        ctx.rotate(random() * Math.PI);
        ctx.globalAlpha = .54 + random() * .46;
        if (pattern === 'spray') circle(0, 0, .22 + random() ** 3 * 3.4);
        else ctx.fillRect(-1.4, -.4, 2 + random() * 1.5, pattern === 'confetti' ? 1.6 : .8);
      });
    } else if (pattern === 'stripes' || pattern === 'airmail' || pattern === 'ribbon') {
      ctx.save();
      if (pattern === 'ribbon') {
        ctx.beginPath();
        ctx.rect(0, h * .88, w, h * .08);
        ctx.clip();
      }
      ctx.translate(w * .5, h * .5);
      ctx.rotate(pattern === 'stripes' ? -.23 : -.64);
      const span = Math.hypot(w, h);
      for (let x = -span, i = 0; x < span; x += 7, i++) {
        ctx.fillStyle = ink(i);
        ctx.fillRect(x, -span, pattern === 'airmail' ? 3.5 : 7, span * 2);
      }
      ctx.restore();
    } else if (pattern === 'marble') {
      const layers = 90;
      for (let i = 0; i < layers; i++) {
        const y = (i / layers) * (h + 55) - 30;
        ctx.strokeStyle = ink(i);
        ctx.lineWidth = .13 + random() ** 3 * 1.15;
        ctx.globalAlpha = .24 + random() * .45;
        ctx.beginPath();
        ctx.moveTo(-2, y);
        ctx.bezierCurveTo(w * .22, y - 4 + Math.sin(i * .30) * 12, w * .55, y + 41, w + 2, y + 22 + Math.sin(i * .13) * 13);
        ctx.stroke();
      }
    } else if (pattern === 'contact' || pattern === 'slide') {
      ctx.strokeStyle = ink(0);
      ctx.globalAlpha = .8;
      ctx.lineWidth = .45;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.strokeRect(3.4, 3.4, w - 6.8, h - 6.8);
      if (pattern === 'contact') {
        ctx.fillStyle = ink(0);
        ctx.font = '2.5px monospace';
        ctx.fillText('◆  1     1A     2     2A     3', 5, h - 5);
      }
    } else if (pattern === 'scales') {
      for (let y = 0, row = 0; y < h + 8; y += 6, row++) {
        for (let x = row % 2 ? -4 : 0, col = 0; x < w + 7; x += 8, col++) {
          ctx.fillStyle = ink(row + col);
          ctx.strokeStyle = '#F6EEEE';
          ctx.lineWidth = .3;
          ctx.beginPath();
          ctx.arc(x, y, 4.2, 0, Math.PI);
          ctx.fill();
          ctx.stroke();
        }
      }
    } else if (pattern === 'glass' || pattern === 'comic' || pattern === 'retinex') {
      if (pattern === 'retinex') {
        const stripe = h / palette.length;
        palette.forEach((tone, i) => {
          ctx.fillStyle = tone;
          ctx.fillRect(0, i * stripe, w, stripe + .3);
        });
      } else {
        for (let i = 0; i < 7; i++) {
          const x = i * w / 6;
          const y = (i % 2 ? .67 : .82) * h;
          ctx.fillStyle = ink(i);
          ctx.strokeStyle = color;
          ctx.lineWidth = .7;
          ctx.beginPath();
          ctx.moveTo(x - 12, -2);
          ctx.lineTo(x + 16, -2);
          ctx.lineTo(x + 5, y);
          ctx.lineTo(x + 26, h + 2);
          ctx.lineTo(x - 8, h + 2);
          ctx.lineTo(x - 16, y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
      if (pattern === 'comic') scatter(220, () => { ctx.globalAlpha = .5; circle(0, 0, .45); });
    } else if (pattern === 'camo') {
      scatter(74, () => {
        ctx.rotate(random() * Math.PI);
        ctx.beginPath();
        ctx.ellipse(0, 0, 2 + random() * 13, 1.6 + random() * 4, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (pattern === 'flames') {
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = ink(i);
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x < w + 10; x += 8) {
          const base = h * (.85 + i * .04);
          ctx.quadraticCurveTo(x + 1, base, x + 4, base - 2 - (1 - i * .28) * random() * 12);
          ctx.quadraticCurveTo(x + 6, base, x + 8, base);
        }
        ctx.lineTo(w, h);
        ctx.fill();
      }
    } else {
      scatter(64, () => {
        const size = 1.8 + random() * 2.2;
        ctx.rotate((random() - .5) * 2);
        ctx.globalAlpha = .78;
        if (pattern === 'flowers') {
          for (let petal = 0; petal < 5; petal++) {
            const angle = petal * Math.PI * 2 / 5;
            circle(Math.cos(angle) * size * .55, Math.sin(angle) * size * .55, size * .42);
          }
          ctx.fillStyle = '#FFF5BB';
          circle(0, 0, size * .29);
        } else {
          ctx.beginPath();
          if (pattern === 'hearts') {
            ctx.moveTo(0, size);
            ctx.bezierCurveTo(-size * 2, -size * .4, -size * .5, -size * 1.35, 0, -.4);
            ctx.bezierCurveTo(size * .5, -size * 1.35, size * 2, -size * .4, 0, size);
          } else if (pattern === 'leaves' || pattern === 'bows') {
            ctx.moveTo(-size, -size * .64);
            ctx.bezierCurveTo(0, -size, 0, size, size, -size * .64);
            ctx.bezierCurveTo(size * 1.4, size, 0, size * .7, -size, -size * .64);
          } else {
            ctx.moveTo(-size, -size);
            ctx.lineTo(0, -size * .6);
            ctx.lineTo(-size * .23, .3);
            ctx.lineTo(size, size);
            ctx.lineTo(size * .4, -.45);
            ctx.lineTo(size * .7, -size * .65);
          }
          ctx.closePath();
          ctx.fill();
        }
      });
    }
    ctx.restore();
  }

  function thumbnail(border, width, height, photo) {
    if (border.instant.pattern === 'solid') return '';
    if (patternedThumbs.has(border)) return patternedThumbs.get(border);
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * 2);
    canvas.height = Math.ceil(height * 2);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = border.color;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const opening = border.instant.opening === 'round' && aperture(
      photo.x * canvas.width / width, photo.y * canvas.height / height,
      photo.width * canvas.width / width, photo.height * canvas.height / height,
    );
    paint(ctx, canvas.width, canvas.height, border, opening);
    const url = canvas.toDataURL();
    patternedThumbs.set(border, url);
    return url;
  }

  function aperture(x, y, width, height) {
    return { x: x + width / 2, y: y + height / 2, radius: Math.min(width, height) * .45 };
  }

  return {
    presets, paint, thumbnail, aperture,
    label: id => formats[id]?.[0],
    subsets: { polaroid: ['classic', 'go', 'spectra', '8x10'], instax: ['mini', 'square', 'wide'] },
  };
})();
