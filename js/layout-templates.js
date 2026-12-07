/** Original page layouts for the PhotoFrame layout studio. Coordinates are in canvas pixels. */
window.LayoutTemplates = (() => {
  const photo = (x, y, w, h) => ({ type: 'photo', x, y, w, h, fit: 'cover', source: 'original' });
  const text = (value, x, y, w, h, size, color, style = {}) => ({
    type: 'text', text: value, x, y, w, h, size, color, font: 'system-ui', ...style,
  });
  const block = (x, y, w, h, color) => ({ type: 'shape', x, y, w, h, color });
  const ink = '#292c27', muted = '#586958', light = '#ede9dd', copper = '#a64e31';
  const groups = [
    { name: '单张与封面', templates: [
      { id: 'after-light', name: '山外来信', width: 1080, height: 1350, color: '#f4f0e5', pages: 1, items: [
        text('FIELD NOTES     /     VOL. 01', 72, 70, 700, 40, 28, muted, { bold: true }),
        block(72, 128, 936, 3, muted),
        photo(72, 166, 936, 838),
        text('山外来信', 72, 1057, 750, 104, 78, ink, { bold: true }),
        text('在路上留下的几帧', 76, 1178, 700, 55, 34, muted),
        text('01', 891, 1130, 116, 90, 65, copper, { align: 'right' }),
      ] },
      { id: 'vertical-quiet', name: '日影切片', width: 1080, height: 1350, color: '#242b28', pages: 1, items: [
        photo(300, 72, 708, 1206),
        text('日影\n切片', 62, 124, 200, 240, 82, light, { bold: true, lineHeight: 1.14 }),
        block(66, 384, 78, 4, '#d69061'),
        text('LIGHT\nIN TIME', 66, 420, 195, 120, 30, '#d7a37e', { lineHeight: 1.35 }),
        text('摄影札记  /  01', 66, 1218, 221, 50, 26, light),
      ] },
      { id: 'day-postcard', name: '晴日邮戳', width: 1080, height: 1080, color: '#e5ded0', pages: 1, items: [
        block(108, 86, 864, 908, '#fff8ec'),
        photo(145, 123, 790, 673),
        text('寄给某个晴天', 147, 846, 710, 85, 56, ink, { bold: true }),
        text('P.S.', 803, 866, 120, 45, 34, copper, { align: 'right', italic: true }),
      ] },
    ] },
    { name: '照片组与索引', templates: [
      { id: 'darkroom-index', name: '暗房索引', width: 1080, height: 1350, color: '#252825', pages: 1, items: [
        text('暗房索引', 65, 72, 650, 92, 69, light, { bold: true }),
        text('CONTACT  /  135', 665, 108, 350, 52, 33, '#d1a467', { align: 'right' }),
        ...Array.from({ length: 6 }, (_, i) => {
          const x = 65 + i % 2 * 491, y = 205 + Math.floor(i / 2) * 333;
          return [photo(x, y, 459, 272), text(String(i + 1).padStart(2, '0'), x, y + 282, 120, 40, 24, '#d1a467')];
        }).flat(),
        block(65, 1230, 950, 2, '#858679'),
        text('胶卷记录  /  选片', 65, 1263, 900, 40, 27, light),
      ] },
      { id: 'shoreline', name: '两岸之间', width: 1080, height: 1350, color: '#dbe4db', pages: 1, items: [
        photo(71, 60, 665, 663), photo(375, 641, 635, 647),
        text('A\nCROSSING', 771, 104, 240, 136, 41, muted, { bold: true }),
        text('两岸之间', 71, 1080, 280, 140, 52, ink, { bold: true }),
        text('镜头的两边', 72, 1200, 280, 45, 31, muted),
      ] },
      { id: 'exposure-log', name: '快门笔记', width: 1080, height: 1350, color: '#f0efe8', pages: 1, items: [
        text('EXPOSURE REPORT', 73, 66, 800, 54, 38, muted, { bold: true }),
        photo(73, 139, 934, 914),
        block(73, 1096, 934, 3, muted),
        text('快门笔记', 73, 1133, 580, 83, 62, ink, { bold: true }),
        text('器材与曝光参数', 74, 1224, 927, 80, 31, muted, { metadataSlot: 0 }),
      ] },
    ] },
    { name: '多页作品', templates: [
      { id: 'three-part-route', name: '路过三站', width: 1080, height: 1350, color: '#ece6d9', pages: 3, items: [
        text('路过三站', 72, 118, 920, 130, 100, ink, { bold: true }),
        text('A SHORT JOURNEY   /   THREE FRAMES', 77, 284, 940, 54, 34, copper),
        photo(72, 381, 936, 892),
        photo(1152, 76, 936, 822), text('02  /  途中', 1152, 970, 936, 105, 66, ink, { bold: true }),
        photo(2232, 258, 936, 997), text('03  /  回望', 2232, 106, 936, 100, 65, ink, { bold: true }),
      ] },
      { id: 'panoramic-diary', name: '一格之外', width: 1080, height: 1080, color: '#e0e9e7', pages: 2, items: [
        text('一格之外', 72, 70, 800, 115, 78, ink, { bold: true }),
        photo(72, 225, 2016, 689),
        text('PANORAMA  /  01', 72, 960, 880, 54, 32, muted),
        text('另一端的风景', 1200, 960, 888, 55, 34, muted, { align: 'right' }),
      ] },
      { id: 'gallery-fold', name: '展墙折页', width: 1080, height: 1350, color: '#f3eee5', pages: 2, items: [
        block(0, 0, 1080, 190, '#354941'),
        text('展墙折页', 80, 65, 850, 110, 76, light, { bold: true }),
        photo(117, 265, 846, 820), text('PLATE  A', 118, 1172, 650, 72, 40, muted),
        photo(1180, 119, 880, 486), photo(1180, 646, 880, 486),
        text('PLATES  B — C', 1180, 1172, 870, 72, 40, muted),
      ] },
    ] },
  ];
  const swatch = {
    cream: ['#f4edde','#272721','#8f5137'], sage: ['#dce4d9','#263b34','#536b50'],
    slate: ['#dbe1e4','#243440','#446e85'], dark: ['#272b2c','#f2eee5','#ccaf74'],
    sand: ['#e9ddc8','#392d24','#906b4c'], rose: ['#ebdfdc','#3e2b32','#9a5364'],
  };
  const mark = (x,y,w,h,stickerId) => ({ type:'sticker',x,y,w,h,stickerId });
  const titled = (name,key,color,items,pages=1,width=1080,height=1350) => ({
    id:`editorial-${key}`, name, color, items, pages, width, height,
  });

  const smart = [
    groups[1].templates.pop(),
    titled('机背放映','camera-screen','#dfdfd5',[
      text('机背放映',80,91,900,105,84,ink,{bold:true}),
      text('REVIEW  /  REAR DISPLAY',84,222,880,49,33,muted),
      {...block(75,367,930,582,'#262727'),radius:42},
      {...block(116,412,711,480,'#141515'),radius:15},
      photo(132,428,679,448),
      {...block(866,449,71,71,'#8f8c82'),radius:36},
      {...block(861,571,82,82,'#464742'),radius:41},
      {...block(884,596,34,34,'#222321'),radius:17},
      block(864,745,83,10,'#7b7666'), block(864,786,65,10,'#7b7666'),
      text('拍摄参数',80,1054,860,85,55,ink,{bold:true}),
      text('曝光记录',83,1176,910,95,36,muted,{metadataSlot:0}),
    ]),
    titled('器材档案','camera-record','#e5ddd0',[
      text('器材档案',72,76,900,95,74,ink,{bold:true}),
      photo(72,204,936,790), block(72,1023,936,3,muted),
      mark(72,1055,240,190,'camera-mamiya-rb67'),
      text('FIELD EQUIPMENT',354,1077,650,58,39,ink,{bold:true}),
      text('器材与曝光',354,1160,650,110,31,muted,{metadataSlot:0}),
    ]),
    titled('光圈实录','aperture','#262d2a',[
      photo(69,72,942,997), block(69,1106,942,4,'#d1ae68'),
      text('光圈实录',69,1142,338,113,61,'#f3eee1',{bold:true}),
      text('曝光记录',430,1144,581,138,32,'#e0c997',{metadataSlot:0,align:'right'}),
    ]),
    titled('双机对照','dual-camera','#e0e8e6',[
      text('双机对照',63,74,950,105,70,ink,{bold:true}),
      photo(63,239,460,647), photo(556,239,460,647),
      text('视角 A',63,930,460,64,45,ink,{bold:true}),
      text('参数 A',63,1037,460,192,32,muted,{metadataSlot:0}),
      text('视角 B',556,930,460,64,45,ink,{bold:true}),
      text('参数 B',556,1037,460,192,32,muted,{metadataSlot:1}),
    ]),
    titled('帧号索记','frame-exposure','#e9dfcd',[
      block(62,63,956,146,'#603c2d'),
      text('帧号索记  /  01',87,98,903,80,59,'#fff4e4',{bold:true}),
      photo(62,257,956,818),
      text('胶片拍摄记录',65,1118,505,60,43,ink,{bold:true}),
      text('器材与曝光',65,1212,950,76,33,muted,{metadataSlot:0}),
      mark(817,1085,196,108,'135-portra400'),
    ]),
  ];

  const covers = [
    ['风从海上来','sea-wind','slate',100,68,880,896,82,1040,70,'风与潮'],
    ['停在黄昏','dusk-stop','sand',76,264,928,1010,75,79,87,'傍晚记录'],
    ['林间回音','forest-echo','sage',60,60,960,764,60,926,103,'林中摄影'],
    ['房间的光','room-light','cream',166,102,748,925,168,1093,65,'室内观察'],
    ['远街','far-street','dark',331,71,676,1210,59,190,85,'城市速写'],
    ['南窗','south-window','rose',92,286,892,842,92,80,100,'朝向南方'],
    ['旧路口','street-corner','dark',55,176,970,1032,58,65,58,'街景切片'],
    ['留一格晴空','clear-space','slate',104,80,872,732,103,910,92,'天空备忘'],
  ].map(([name,key,palette,x,y,w,h,tx,ty,size,caption]) => {
    const [paper,ink,accent] = swatch[palette];
    const titleWidth = tx < x && x-tx > 200 && ty < y+h ? x-tx-12 : 1080-tx-62;
    return titled(name,key,paper,[
      photo(x,y,w,h), text(name,tx,ty,titleWidth,150,size,ink,{bold:true,lineHeight:1}),
      text(caption,tx,ty+150,titleWidth,57,30,accent),
    ]);
  });

  const ordered = [
    ['六码接触表','six-index','dark',3,2,64,210,18,84],
    ['雨日方格','rain-grid','slate',2,2,80,151,27,31],
    ['四色记录','four-tones','rose',2,2,124,201,18,72],
    ['同一条路','one-road','sand',1,3,95,186,26,54],
    ['并列观察','side-study','sage',3,1,52,318,14,140],
    ['次序之外','sequence','cream',3,3,60,194,13,51],
    ['竖向记录','vertical-sequence','dark',2,3,72,136,24,45],
    ['小幅展映','small-projection','sand',4,2,62,274,16,103],
    ['周末样片','weekend-proof','slate',2,1,93,305,25,148],
  ].map(([name,key,palette,cols,rows,margin,top,gap,bottom]) => {
    const [paper,ink,accent] = swatch[palette];
    const w = (1080-2*margin-(cols-1)*gap)/cols, h = (1350-top-bottom-(rows-1)*gap)/rows;
    return titled(name,key,paper,[
      text(name,margin,Math.max(28,top-119),1080-2*margin,104,70,ink,{bold:true}),
      ...Array.from({length:cols*rows},(_,index) => {
        const x = margin+(index%cols)*(w+gap), y = top+Math.floor(index/cols)*(h+gap);
        return [photo(x,y,w,h-35),text(String(index+1).padStart(2,'0'),x,y+h-31,w,30,23,accent)];
      }).flat(),
    ]);
  });

  const articles = [
    ['今天去看海','go-sea','slate',72,224,935,668,76,964,1],
    ['陌生街区','unknown-quarter','dark',272,71,731,891,71,1025,1],
    ['溪谷手记','valley-journal','sage',75,409,931,867,75,70,0],
    ['光线笔录','light-ledger','cream',60,70,587,732,663,119,0],
    ['城市边缘','city-edge','sand',69,168,569,1110,675,240,0],
    ['栖居物语','home-story','rose',74,153,933,738,76,925,1],
    ['向风的小径','wind-path','sage',392,319,614,958,64,82,0],
    ['半日闲时','half-day','cream',78,74,923,624,78,805,1],
    ['旧镜头的新路','old-lens','dark',82,269,914,653,82,933,0],
    ['经过长街','long-street','slate',69,73,944,793,70,905,0],
    ['山谷的天气','valley-weather','sand',355,76,648,688,75,830,1],
    ['云下收信','under-cloud','rose',75,304,929,629,78,70,0],
  ].map(([name,key,palette,x,y,w,h,tx,ty,secondary]) => {
    const [paper,ink,accent] = swatch[palette];
    const col = tx > 300 ? 1080-tx-57 : tx < x && x-tx > 260 && ty < y+h ? x-tx-22 : 1080-tx-58;
    const space = ty > y ? 1350-ty : y-ty;
    const ruleY = ty+118;
    const content = [
      photo(x,y,w,h), text(name,tx,ty,col,115,tx>300?58:72,ink,{bold:true,lineHeight:1}),
      block(tx,ruleY,Math.min(150,col),3,accent),
      text('摄影随笔  /  01',tx,ruleY+29,col,52,31,accent),
      text('在这些光影之间，留下一段属于自己的观察与记录。',tx,ruleY+93,col,Math.max(45,space-222),34,ink,{lineHeight:1.44}),
    ];
    if (secondary && space > 315) content.push(photo(814,ty+83,192,Math.min(148,space-95)));
    return titled(name,key,paper,content);
  });

  const books = [
    ['逢山记','meet-mountain','sage',4,'纵页'],
    ['海岸一周','coast-week','slate',5,'宽页'],
    ['晚归的人','late-return','dark',3,'图文'],
    ['春庭小册','spring-court','rose',4,'双照'],
    ['桥的两端','bridge-ends','cream',2,'宽页'],
    ['旅行底片册','travel-negative','sand',6,'索引'],
    ['屋檐下的照片','under-roof','cream',3,'纵页'],
    ['观察者手记','observer','slate',4,'图文'],
    ['一城两面','city-faces','dark',4,'双照'],
    ['窗外来客','window-visitor','sage',3,'索引'],
    ['周末展刊','weekend-edition','rose',6,'图文'],
    ['我们曾走过','walked','sand',5,'纵页'],
    ['记一日','one-day','cream',3,'宽页'],
  ].map(([name,key,palette,pages,pattern]) => {
    const [paper,ink,accent] = swatch[palette];
    const width = pattern === '宽页' ? 1200 : 1080, height = pattern === '宽页' ? 960 : 1350;
    const items = [
      text(name,70,80,width-140,130,84,ink,{bold:true}), block(73,239,width-146,4,accent),
      photo(73,290,width-146,height-456),
      text('摄影作品集',74,height-112,width-148,44,32,accent),
    ];
    for (let i=1;i<pages;i++) {
      const x = i*width+72;
      const label = `${String(i+1).padStart(2,'0')}  /  ${name}`;
      items.push(text(label,x,68,width-144,65,43,ink,{bold:true}));
      if (pattern === '双照') {
        items.push(photo(x,174,648,536),photo(x+312,757,615,490));
      } else if (pattern === '索引') {
        for (let j=0;j<4;j++) items.push(photo(x+(j%2)*482,184+Math.floor(j/2)*480,454,434));
      } else if (pattern === '图文') {
        items.push(photo(x,173,934,680),text('在这里记录拍摄的地点、当时的光线和自己的感受。',x,941,770,195,40,ink,{lineHeight:1.45}));
      } else {
        const inset = pattern === '纵页' && i % 2 ? 170 : 0;
        items.push(photo(x+inset,157,width-144-inset,height-296));
      }
      items.push(block(x,height-105,width-144,3,accent),text(`PLATE  /  ${i+1}`,x,height-81,width-144,43,26,accent));
    }
    return titled(name,key,paper,items,pages,width,height);
  });

  groups[0].templates.push(...covers);
  groups[1].templates.push(...ordered);
  groups[2].name = '摄影书与杂志';
  groups[2].templates.push(...books);
  groups.push({ name:'器材与拍摄信息', templates:smart },{ name:'海报与图文', templates:articles });
  const newCovers = [
    ['青瓦檐下','tile-shadows','sage',1080,1440,64,220,952,1050,'地方纪事'],
    ['白昼明信片','day-post','cream',1080,1080,102,94,876,616,'寄自这一刻'],
    ['潮水线','tidal-line','slate',1200,900,72,55,1056,593,'海岸观察'],
    ['拂晓之前','before-dawn','dark',1080,1440,72,464,936,888,'夜间摄影'],
    ['向阳的门','sunlit-door','sand',1080,1350,275,115,730,1120,'一门一景'],
    ['风吹旧院','old-courtyard','sand',1080,1350,156,156,768,774,'家与远方'],
    ['迟来的晴天','late-sun','rose',1080,1440,62,345,956,980,'光落下来'],
    ['林道尽头','forest-road','sage',1200,900,64,79,650,744,'见山见路'],
  ].map(([name,key,palette,width,height,x,y,w,h,caption]) => {
    const [paper,ink,accent] = swatch[palette];
    const upper = y >= 200 && x < 200;
    const side = !upper && (x > 220 || width-x-w > 300);
    const size = side ? 51 : 74;
    const tx = side && x < 200 ? x+w+42 : 68;
    const tw = side && x > 220 ? x-90 : width-tx-65;
    const ty = upper ? 56 : side ? Math.max(72,y+33) : Math.min(height-155,y+h+25);
    return titled(name,`cover-${key}`,paper,[
      photo(x,y,w,h), text(name,tx,ty,tw,size*2.3,size,ink,{bold:true,lineHeight:1.05}),
      text(caption,tx,ty+size*2.25,tw,40,29,accent),
    ],1,width,height);
  });

  const groupStudies = [
    ['车窗取样','train-window','slate',[[70,195,940,565],[70,810,455,390],[555,810,455,390]]],
    ['天台四季','roof-seasons','cream',[[80,185,443,505],[557,185,443,505],[80,738,443,505],[557,738,443,505]]],
    ['同一片树荫','shared-shade','sage',[[65,167,594,914],[693,168,321,385],[693,587,321,494]]],
    ['城南色票','south-city','rose',[[68,205,294,823],[393,205,294,823],[718,205,294,823]]],
    ['黑夜编号','night-numbers','dark',[[73,200,440,315],[567,200,440,315],[73,546,440,315],[567,546,440,315],[73,892,440,315],[567,892,440,315]]],
    ['回程小站','return-stops','sand',[[70,183,714,521],[302,680,708,540]]],
    ['风景的两种距离','two-distances','slate',[[69,177,942,462],[134,683,812,459]]],
    ['雨过三街','after-three-streets','sage',[[71,198,938,399],[71,641,455,574],[554,641,455,574]]],
  ].map(([name,key,palette,slots]) => {
    const [paper,ink,accent] = swatch[palette];
    return titled(name,`series-${key}`,paper,[
      text(name,70,64,940,100,66,ink,{bold:true}), ...slots.map(slot => photo(...slot)),
      block(70,1254,940,3,accent), text('观测记录   /   PHOTOGRAPHS',70,1278,940,42,24,accent),
    ]);
  });

  const technical = [
    ['测光边记','meter-notes','dark','镜头参数',[[72,157,936,868]]],
    ['同焦距观察','focal-survey','cream','焦段对照',[[70,219,454,786],[556,219,454,786]]],
    ['日常相机档','daily-camera','sand','器材索引',[[60,169,960,812]]],
    ['曝光方格','exposure-squares','slate','曝光索引',[[73,170,445,760],[562,170,445,760]]],
    ['长曝札记','long-exposure','dark','拍摄记录',[[74,246,932,796]]],
    ['胶卷随身卡','roll-pocket','sage','胶卷资料',[[170,185,740,830]]],
  ].map(([name,key,palette,caption,slots]) => {
    const [paper,ink,accent] = swatch[palette];
    const two = slots.length > 1;
    return titled(name,`exif-${key}`,paper,[
      text(name,70,56,940,100,62,ink,{bold:true}), ...slots.map(slot => photo(...slot)),
      block(70,1064,940,4,accent),
      text(caption,70,1104,600,55,36,ink,{bold:true}),
      ...slots.map((_,index) => text('拍摄参数',70+index*486,1180,two?452:940,104,31,ink,{metadataSlot:index,lineHeight:1.23})),
      ...(!two && palette === 'sand' ? [mark(825,1079,175,111,'camera-mamiya-rb67')] : []),
    ]);
  });

  const posterLayouts = [
    ['一盏末班车','last-train','dark',1080,1440,60,460,960,745,'走进夜里，下一站还有灯。'],
    ['房檐上的下午','sun-on-eaves','cream',1080,1350,55,185,970,761,'山风过得很慢。'],
    ['秋天书签','autumn-bookmark','sand',1080,1440,456,63,558,1314,'一路捡拾微光。'],
    ['夏末来电','summer-call','rose',1080,1440,70,446,940,900,'风把一季的颜色写在窗上。'],
    ['水边空椅','empty-chair','slate',1080,1350,258,85,736,761,'留给晚来的人。'],
    ['此间有风','wind-here','sage',1200,900,438,64,698,772,'让图片和空白并排。'],
  ].map(([name,key,palette,width,height,x,y,w,h,caption]) => {
    const [paper,ink,accent] = swatch[palette];
    const side = x > 350;
    const upper = y > 300 && !side;
    const tx = 66, tw = side ? x-108 : width-132;
    const ty = upper || side ? 77 : y+h+35;
    const size = side ? 60 : 78;
    return titled(name,`poster-${key}`,paper,[
      photo(x,y,w,h), text(name,tx,ty,tw,174,size,ink,{bold:true,lineHeight:1}),
      block(tx,ty+174,Math.min(180,tw),4,accent),
      text(caption,tx,ty+202,tw,105,32,accent,{lineHeight:1.35}),
    ],1,width,height);
  });

  const conceptBoards = [
    ['雾色视觉笔记','mist-board','slate',[[68,202,594,627],[711,202,300,290],[711,536,300,293]],'雾 / 水 / 光'],
    ['石与晨光','stone-light','sand',[[64,184,620,790],[726,388,290,325]],'色彩与表面'],
    ['微绿样本','green-samples','sage',[[69,300,455,694],[557,145,453,568]],'叶片与光泽'],
    ['线条备忘录','line-memo','cream',[[65,172,953,527],[598,738,420,470]],'秩序与留白'],
    ['厚纸与炭笔','charcoal-paper','dark',[[65,194,455,590],[559,194,455,590]],'黑白和材质'],
    ['盐与灰','salt-ash','slate',[[65,191,951,637]],'低饱和观察'],
    ['米白展签','ivory-panel','cream',[[63,182,651,748],[752,225,264,381]],'展陈与纸张'],
  ].map(([name,key,palette,slots,caption]) => {
    const [paper,ink,accent] = swatch[palette];
    return titled(name,`study-${key}`,paper,[
      text(name,63,48,950,114,69,ink,{bold:true}), ...slots.map(slot => photo(...slot)),
      text(caption,68,1052,466,100,39,ink,{bold:true}),
      block(67,1164,125,71,accent), block(202,1164,125,71,ink), block(337,1164,125,71,paper===light?'#c5bcac':'#b3aea2'),
      text('视觉资料与材质记录',69,1260,940,62,29,accent),
    ]);
  });

  const publication = [
    ['城市底片月刊','city-roll','dark',5,'feature','band'],
    ['拍摄现场手册','field-manual','sand',4,'index','split'],
    ['沿海录音特辑','coast-volume','slate',6,'wide','margin'],
    ['间隔号','interval','cream',4,'type','split'],
    ['林间季报','forest-journal','sage',5,'double','full'],
    ['白墙通讯','white-wall','cream',3,'feature','margin'],
    ['褶皱纸刊','fold-journal','rose',4,'index','full'],
    ['返航航刊','return-review','slate',6,'wide','split'],
  ];
  const portfolios = [
    ['认真看过的地方','seen-places','cream',5,'feature','margin'],
    ['留在街角','street-corner-work','dark',6,'index','band'],
    ['山风影集','mountain-portfolio','sage',4,'double','split'],
    ['河岸取景记','river-portfolio','slate',5,'wide','full'],
    ['从白到黑','white-to-black','cream',4,'type','margin'],
    ['小城采访录','town-interviews','sand',6,'feature','split'],
    ['年轻的光','young-light','rose',7,'double','full'],
  ];
  function publicationCover(style,name,label,width,height,colors) {
    const [paper,ink,accent] = colors;
    if (style === 'margin') return [
      photo(66,64,width-132,height-388),
      block(66,height-288,width-132,3,accent),
      text(name,66,height-250,width-132,94,68,ink,{bold:true}),
      text(label,68,height-139,width-136,55,30,accent),
    ];
    if (style === 'split') return [
      photo(406,66,width-472,height-132),
      text(label,66,94,290,55,29,accent),
      text(name,66,198,300,245,59,ink,{bold:true,lineHeight:1.15}),
      block(66,height-167,211,3,accent),
      text('VOLUME  01',66,height-128,278,64,29,ink),
    ];
    if (style === 'full') return [
      photo(0,0,width,height-223),
      block(0,height-223,width,223,ink),
      text(name,58,height-186,width-116,101,70,paper,{bold:true}),
      text(label,60,height-73,width-120,49,32,paper),
    ];
    return [
      block(0,0,width,216,ink), text(name,66,52,width-130,110,72,paper,{bold:true}),
      text(label,68,160,width-136,42,28,paper),
      photo(66,262,width-132,height-400),
      text('VOLUME  01',67,height-94,width-134,45,32,accent,{bold:true}),
    ];
  }
  function publicationLayouts(data, label) {
    return data.map(([name,key,palette,pages,pattern,cover]) => {
      const colors = swatch[palette];
      const [paper,ink,accent] = colors;
      const width = pattern === 'wide' ? 1200 : 1080;
      const height = pattern === 'wide' ? 900 : 1440;
      const items = publicationCover(cover,name,label,width,height,colors);
      for (let index=1; index<pages; index++) {
        const x = index*width+65;
        items.push(text(`${String(index+1).padStart(2,'0')}  /  ${name}`,x,64,width-130,70,43,ink,{bold:true}));
        if (pattern === 'index') {
          for (let i=0;i<4;i++) items.push(photo(x+i%2*485,176+Math.floor(i/2)*505,465,456));
        } else if (pattern === 'double') {
          items.push(photo(x,198,669,551),photo(x+257,764,692,493));
        } else if (pattern === 'type') {
          items.push(photo(x,196,528,1040),text('从这一页开始添上摄影手记。',x+573,244,362,540,42,ink,{bold:true,lineHeight:1.36}));
        } else if (pattern === 'wide') {
          items.push(photo(x+(index%2)*88,143,width-130-(index%2)*88,height-265));
        } else {
          items.push(photo(x,190,width-130,810),text('场景、时间与拍摄记录',x,height-321,width-130,94,43,ink,{bold:true}));
        }
        items.push(block(x,height-105,width-130,3,accent),text(`PLATE ${index+1}`,x,height-78,width-130,48,28,accent,{align:'right'}));
      }
      return titled(name,`book-${key}`,paper,items,pages,width,height);
    });
  }

  groups[0].templates.push(...newCovers);
  groups[1].templates.push(...groupStudies);
  groups[3].templates.push(...technical);
  groups[4].templates.push(...posterLayouts);
  groups.push(
    { name:'杂志与手册', templates:publicationLayouts(publication,'影像刊物') },
    { name:'视觉提案', templates:conceptBoards },
    { name:'摄影作品集', templates:publicationLayouts(portfolios,'摄影作品集') },
  );
  return { groups };
})();
