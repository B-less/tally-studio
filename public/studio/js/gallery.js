// Ready-made title designs for the Add input window. All are Tally's own; each one opens as editable pieces on the canvas.
import { newItem, newPlace } from './design.js';

const tx = (name, p) => newItem('text', { name, mode: 'line', ...p });
const bx = (name, p) => newItem('rect', { name, ...p });
const el = (name, p) => newItem('ellipse', { name, ...p });
const free = (items, props = {}) => ({ template: 'canvas', items, ...props });
const SUB = { font: 'sans', weight: 500, color: '#d2d6da' };

export const GALLERY_CATS = { lower: 'Lower thirds', ticker: 'Tickers', score: 'Scoreboards', timer: 'Timers', card: 'Full screen', pics: 'With pictures', social: 'Social', blank: 'Blank' };
export const GALLERY = [
  { id: 'lt-bar', cat: 'lower', name: 'Accent bar', make: () => ({ template: 'lower' }) },
  { id: 'lt-under', cat: 'lower', name: 'Underline', make: () => {
    const n = tx('Name', { bind: 'name', x: 80, y: 530, w: 700, h: 64, size: 56, weight: 700, shadow: true });
    return free([n, bx('Line', { x: 80, y: 598, w: 300, h: 5, fill: '$accent', fit: { ids: [n.id], pad: 0 } }), tx('Title', { bind: 'title', x: 80, y: 610, w: 700, h: 40, size: 28, ...SUB, color: '#ffffff', shadow: true })], { accent: '#f0a000' });
  } },
  { id: 'lt-pill', cat: 'lower', name: 'Pill', make: () => {
    const n = tx('Name', { bind: 'name', x: 118, y: 566, w: 460, h: 56, size: 38, weight: 700, color: '#10161b' }), s = tx('Title', { bind: 'title', x: 118, y: 626, w: 560, h: 34, size: 24, ...SUB, color: '#ffffff', shadow: true });
    return free([bx('Pill', { x: 80, y: 566, w: 400, h: 56, r: 28, fill: '#ffffff', fit: { ids: [n.id], pad: 76 } }), el('Dot', { x: 92, y: 586, w: 16, h: 16, fill: '$accent' }), n, s], { accent: '#2f7df6' });
  } },
  { id: 'lt-split', cat: 'lower', name: 'Two blocks', make: () => {
    const n = tx('Name', { bind: 'name', x: 92, y: 528, w: 560, h: 60, size: 44, weight: 700 }), s = tx('Title', { bind: 'title', x: 92, y: 588, w: 640, h: 44, size: 26, font: 'sans', weight: 600, color: '#10161b' });
    return free([bx('Name block', { x: 72, y: 528, w: 420, h: 60, fill: '$accent', fit: { ids: [n.id], pad: 40 } }), bx('Title block', { x: 72, y: 588, w: 420, h: 44, fill: '#f3f5f6', fit: { ids: [s.id], pad: 40 } }), n, s], { accent: '#0f5c6e' });
  } },
  { id: 'lt-right', cat: 'lower', name: 'Right side', make: () => free([
    bx('Panel', { x: 740, y: 520, w: 468, h: 112, r: 6, fill: '#0e1012', o: .85 }), bx('Accent bar', { x: 1200, y: 520, w: 8, h: 112, fill: '$accent' }),
    tx('Name', { bind: 'name', x: 760, y: 530, w: 420, h: 54, size: 44, mode: 'shrink', align: 'right' }), tx('Title', { bind: 'title', x: 760, y: 584, w: 420, h: 38, size: 26, mode: 'shrink', align: 'right', ...SUB })], { accent: '#2cc9c0' }) },
  { id: 'lt-two', cat: 'lower', name: 'Two guests', make: () => free([
    bx('Panel left', { x: 60, y: 560, w: 540, h: 84, fill: '#0e1012', o: .88 }), bx('Bar left', { x: 60, y: 560, w: 540, h: 6, fill: '$colorA' }), tx('Left name', { bind: 'teamA', x: 80, y: 566, w: 500, h: 78, size: 42, mode: 'shrink', align: 'center' }),
    bx('Panel right', { x: 680, y: 560, w: 540, h: 84, fill: '#0e1012', o: .88 }), bx('Bar right', { x: 680, y: 560, w: 540, h: 6, fill: '$colorB' }), tx('Right name', { bind: 'teamB', x: 700, y: 566, w: 500, h: 78, size: 42, mode: 'shrink', align: 'center' })], { teamA: 'First guest', teamB: 'Second guest', colorA: '#9b7bff', colorB: '#2cc9c0' }) },

  { id: 'tk-label', cat: 'ticker', name: 'Label and ticker', make: () => ({ template: 'ticker' }) },
  { id: 'tk-top', cat: 'ticker', name: 'Top ticker', make: () => free([bx('Panel', { x: 0, y: 0, w: 1280, h: 50, fill: '$accent' }), newItem('ticker', { name: 'Ticker', bind: 'text', x: 0, y: 0, w: 1280, h: 50, size: 26, weight: 600 })], { accent: '#123a5a', speed: 100 }) },
  { id: 'tk-clock', cat: 'ticker', name: 'Ticker with clock', make: () => free([
    bx('Panel', { x: 0, y: 650, w: 1280, h: 70, fill: '#0a0c0e', o: .93 }), bx('Top line', { x: 0, y: 646, w: 1280, h: 4, fill: '$accent' }), newItem('ticker', { name: 'Ticker', bind: 'text', x: 0, y: 650, w: 1110, h: 70, size: 30 }),
    bx('Clock box', { x: 1110, y: 650, w: 170, h: 70, fill: '$accent' }), tx('Clock', { bind: 'clock', fmt: 'hm', x: 1110, y: 650, w: 170, h: 70, size: 40, font: 'mono', weight: 400, align: 'center' })], { accent: '#9c1f3f' }) },

  { id: 'sc-strip', cat: 'score', name: 'Score strip', make: () => ({ template: 'score' }) },
  { id: 'sc-stack', cat: 'score', name: 'Stacked', make: () => {
    const row = (k, y) => [bx('Row ' + k, { x: 48, y, w: 300, h: 54, fill: '#0c0e10', o: .92 }), bx('Colour ' + k, { x: 48, y, w: 10, h: 54, fill: '$color' + k }), tx('Team ' + k, { bind: 'team' + k, x: 74, y, w: 180, h: 54, size: 34, mode: 'shrink' }), bx('Score box ' + k, { x: 272, y, w: 76, h: 54, fill: '#f3f5f6' }), tx('Score ' + k, { bind: 'score' + k, x: 272, y, w: 76, h: 54, size: 38, font: 'mono', weight: 400, align: 'center', color: '#10161b' })];
    return free([...row('A', 40), ...row('B', 96), bx('Period box', { x: 48, y: 152, w: 300, h: 36, fill: '$accent' }), tx('Period / timer', { bind: 'periodtimer', x: 48, y: 152, w: 300, h: 36, size: 24, align: 'center' })], { accent: '#33404a' });
  } },
  { id: 'sc-bottom', cat: 'score', name: 'Centre bottom', make: () => free([
    bx('Team A box', { x: 240, y: 610, w: 280, h: 64, fill: '$colorA' }), tx('Team A', { bind: 'teamA', x: 256, y: 610, w: 248, h: 64, size: 40, mode: 'shrink', align: 'center' }), bx('Team B box', { x: 760, y: 610, w: 280, h: 64, fill: '$colorB' }), tx('Team B', { bind: 'teamB', x: 776, y: 610, w: 248, h: 64, size: 40, mode: 'shrink', align: 'center' }),
    bx('Score panel', { x: 520, y: 600, w: 240, h: 84, fill: '#0c0e10' }), tx('Score A', { bind: 'scoreA', x: 526, y: 604, w: 100, h: 76, size: 58, font: 'mono', weight: 400, align: 'center' }), tx('Dash', { text: '–', x: 620, y: 604, w: 40, h: 72, size: 40, align: 'center', color: '#8a939b' }), tx('Score B', { bind: 'scoreB', x: 654, y: 604, w: 100, h: 76, size: 58, font: 'mono', weight: 400, align: 'center' }),
    bx('Period box', { x: 560, y: 684, w: 160, h: 30, fill: '#f3f5f6' }), tx('Period / timer', { bind: 'periodtimer', x: 560, y: 684, w: 160, h: 30, size: 22, align: 'center', color: '#10161b' })]) },
  { id: 'sc-full', cat: 'score', name: 'Full-screen score', make: () => free([
    bx('Background', { x: 0, y: 0, w: 1280, h: 720, fill: '#0c1216' }), bx('Side A', { x: 0, y: 0, w: 24, h: 720, fill: '$colorA' }), bx('Side B', { x: 1256, y: 0, w: 24, h: 720, fill: '$colorB' }),
    tx('Team A', { bind: 'teamA', x: 90, y: 150, w: 460, h: 90, size: 70, mode: 'shrink', align: 'center' }), tx('Team B', { bind: 'teamB', x: 730, y: 150, w: 460, h: 90, size: 70, mode: 'shrink', align: 'center' }),
    tx('Score A', { bind: 'scoreA', x: 90, y: 250, w: 460, h: 260, size: 240, font: 'mono', weight: 400, align: 'center' }), tx('Score B', { bind: 'scoreB', x: 730, y: 250, w: 460, h: 260, size: 240, font: 'mono', weight: 400, align: 'center' }),
    tx('Period / timer', { bind: 'periodtimer', x: 440, y: 560, w: 400, h: 80, size: 56, align: 'center', color: '#ffd06a' })]) },

  { id: 'tm-box', cat: 'timer', name: 'Countdown card', make: () => ({ template: 'countdown' }) },
  { id: 'tm-full', cat: 'timer', name: 'Starting soon', make: () => free([
    bx('Background', { x: 0, y: 0, w: 1280, h: 720, fill: '#101820' }), bx('Band', { x: 0, y: 560, w: 1280, h: 160, fill: '$accent' }), tx('Label', { bind: 'cdLabel', x: 90, y: 130, w: 1100, h: 100, size: 84, weight: 700 }), tx('Timer', { bind: 'timer', x: 80, y: 240, w: 1100, h: 270, size: 250, font: 'mono', weight: 400, flash: '$accent' }), tx('Supporting line', { bind: 'sub', x: 90, y: 590, w: 1100, h: 100, size: 40, ...SUB, color: '#ffffff' })], { accent: '#7a3cc2', sub: 'Thank you for joining us' }) },
  { id: 'tm-corner', cat: 'timer', name: 'Corner timer', make: () => free([bx('Panel', { x: 1030, y: 40, w: 210, h: 70, r: 8, fill: '#0a0c0e', o: .86 }), bx('Progress bar', { x: 1042, y: 98, w: 186, h: 5, fill: '$accent', prog: true }), tx('Timer', { bind: 'timer', x: 1030, y: 40, w: 210, h: 58, size: 48, font: 'mono', weight: 400, align: 'center', flash: '$accent' })], { accent: '#f0a000' }) },
  { id: 'tm-clock', cat: 'timer', name: 'Clock and date', make: () => free([tx('Clock', { bind: 'clock', fmt: 'hm', x: 900, y: 36, w: 330, h: 90, size: 84, font: 'mono', weight: 400, align: 'right', shadow: true }), tx('Date', { bind: 'date', x: 700, y: 124, w: 530, h: 40, size: 26, align: 'right', ...SUB, color: '#ffffff', shadow: true })]) },

  { id: 'cd-head', cat: 'card', name: 'Headline card', make: () => ({ template: 'headline' }) },
  { id: 'cd-title', cat: 'card', name: 'Opening title', make: () => free([bx('Background', { x: 0, y: 0, w: 1280, h: 720, fill: '#121a22' }), el('Large circle', { x: 760, y: -160, w: 760, h: 760, fill: '$accent', o: .9 }), el('Small circle', { x: 700, y: 470, w: 180, h: 180, fill: '#f3f5f6', o: .12 }), tx('Headline', { bind: 'headline', x: 80, y: 250, w: 900, h: 140, size: 120, weight: 700, mode: 'shrink' }), tx('Subtext', { bind: 'sub', x: 84, y: 400, w: 800, h: 60, size: 38, ...SUB })], { accent: '#0f7c8c' }) },
  { id: 'cd-quote', cat: 'card', name: 'Quote', make: () => free([bx('Background', { x: 0, y: 0, w: 1280, h: 720, fill: '#f1efe9' }), bx('Accent bar', { x: 110, y: 170, w: 10, h: 300, fill: '$accent' }), tx('Quote', { bind: 'headline', mode: 'wrap', x: 160, y: 160, w: 960, h: 320, size: 64, font: 'serif', weight: 500, color: '#1b2024', lh: 1.2 }), tx('Who said it', { bind: 'sub', x: 160, y: 510, w: 900, h: 50, size: 32, ...SUB, color: '#4b555d' })], { accent: '#c4552d', headline: 'Type the words here. Long lines wrap by themselves.', sub: 'Name, role' }) },
  { id: 'cd-break', cat: 'card', name: 'Back soon', make: () => free([bx('Background', { x: 0, y: 0, w: 1280, h: 720, fill: '$accent' }), bx('Frame', { x: 60, y: 60, w: 1160, h: 600, fill: '', stroke: '#ffffff', sw: 5 }), tx('Headline', { bind: 'headline', x: 100, y: 250, w: 1080, h: 140, size: 120, weight: 700, align: 'center', mode: 'shrink' }), tx('Subtext', { bind: 'sub', x: 100, y: 400, w: 1080, h: 60, size: 38, align: 'center', ...SUB, color: '#ffffff' })], { accent: '#1f5f43', headline: 'Back soon', sub: 'We will continue in a few minutes' }) },

  // with places for pictures; an empty one shows nothing on air
  { id: 'pc-logo', cat: 'pics', name: 'Corner logo', edit: true, make: () => free([newPlace('logo')]) },
  { id: 'pc-lt-logo', cat: 'pics', name: 'Name with logo', make: () => free([
    bx('Panel', { x: 60, y: 548, w: 700, h: 112, r: 6, fill: '#0e1012', o: .9 }), bx('Logo panel', { x: 60, y: 548, w: 150, h: 112, r: 6, fill: '#f7f8f9' }), bx('Accent bar', { x: 210, y: 548, w: 6, h: 112, fill: '$accent' }), newPlace('logo', { x: 72, y: 558, w: 126, h: 92 }),
    tx('Name', { bind: 'name', x: 236, y: 556, w: 506, h: 56, size: 46, weight: 700, mode: 'shrink' }), tx('Title', { bind: 'title', x: 236, y: 612, w: 506, h: 38, size: 26, mode: 'shrink', ...SUB })], { accent: '#2f7df6' }) },
  { id: 'pc-lt-photo', cat: 'pics', name: 'Name with photo', make: () => free([
    bx('Panel', { x: 130, y: 560, w: 640, h: 96, r: 48, fill: '#0e1012', o: .9 }), el('Ring', { x: 60, y: 534, w: 148, h: 148, fill: '$accent' }), newPlace('photo', { x: 67, y: 541, w: 134, h: 134, r: 67 }),
    tx('Name', { bind: 'name', x: 228, y: 564, w: 506, h: 50, size: 42, weight: 700, mode: 'shrink' }), tx('Title', { bind: 'title', x: 228, y: 612, w: 506, h: 36, size: 25, mode: 'shrink', ...SUB })], { accent: '#2cc9c0' }) },
  { id: 'pc-next', cat: 'pics', name: 'Up next', make: () => free([
    bx('Panel', { x: 60, y: 450, w: 720, h: 210, r: 10, fill: '#0e1012', o: .9 }), newPlace('thumb', { x: 76, y: 466, w: 316, h: 178 }),
    tx('Label', { text: 'Up next', x: 416, y: 470, w: 340, h: 36, size: 26, weight: 700, color: '$accent' }), tx('Headline', { bind: 'headline', mode: 'wrap', valign: 'top', x: 416, y: 510, w: 344, h: 92, size: 38, weight: 700, lh: 1.1 }), tx('Supporting line', { bind: 'sub', x: 416, y: 606, w: 344, h: 36, size: 22, mode: 'shrink', ...SUB })], { accent: '#ffb02e' }) },
  { id: 'pc-sponsors', cat: 'pics', name: 'Sponsor strip', make: () => free([
    bx('Strip', { x: 0, y: 596, w: 1280, h: 124, fill: '#f7f8f9' }), bx('Accent line', { x: 0, y: 590, w: 1280, h: 6, fill: '$accent' }), tx('Label', { text: 'Thanks to our sponsors', mode: 'wrap', x: 40, y: 608, w: 200, h: 100, size: 28, weight: 700, color: '#10161b' }),
    ...[1, 2, 3, 4].map(n => newPlace('sponsor', { name: 'Sponsor ' + n, x: 20 + n * 246, y: 612, w: 220, h: 92 }))], { accent: '#e3281f' }) },
  { id: 'pc-qr', cat: 'pics', name: 'Scan the code', make: () => free([
    bx('Panel', { x: 930, y: 350, w: 290, h: 320, r: 12, fill: '#ffffff' }), newPlace('qr', { x: 965, y: 370, w: 220, h: 220 }), tx('Label', { text: 'Scan to visit', x: 945, y: 600, w: 260, h: 52, size: 34, weight: 700, align: 'center', mode: 'shrink', color: '#10161b' })]) },
  { id: 'pc-guest', cat: 'pics', name: 'Guest card', make: () => free([
    bx('Background', { x: 0, y: 0, w: 1280, h: 720, fill: '#121a22' }), newPlace('back', { name: 'Background picture', o: .35 }), bx('Accent bar', { x: 0, y: 690, w: 1280, h: 30, fill: '$accent' }), newPlace('photo', { x: 100, y: 130, w: 420, h: 460, r: 14 }), newPlace('logo', { x: 1070, y: 44 }),
    tx('Label', { text: 'Tonight', x: 580, y: 210, w: 600, h: 50, size: 36, weight: 700, color: '$accent' }), tx('Name', { bind: 'name', x: 580, y: 266, w: 620, h: 110, size: 92, weight: 700, mode: 'shrink' }), tx('Title', { bind: 'title', x: 580, y: 386, w: 620, h: 56, size: 36, mode: 'shrink', ...SUB })], { accent: '#ffb02e' }) },
  { id: 'pc-score', cat: 'pics', name: 'Score with team logos', make: () => free([
    ...[['A', 220, 220, 330], ['B', 750, 964, 758]].flatMap(([q, px, lx, tx0]) => [bx(`Team ${q} box`, { x: px, y: 606, w: 310, h: 76, fill: '$color' + q }), bx(`Logo ${q} panel`, { x: lx, y: 606, w: 96, h: 76, fill: '#f7f8f9' }), newPlace('logo', { name: `Logo ${q}`, x: lx + 6, y: 611, w: 84, h: 66 }), tx('Team ' + q, { bind: 'team' + q, x: tx0, y: 606, w: 196, h: 76, size: 42, weight: 700, mode: 'shrink', align: 'center' })]),
    bx('Score panel', { x: 530, y: 596, w: 220, h: 96, fill: '#0c0e10' }), tx('Score A', { bind: 'scoreA', x: 534, y: 600, w: 96, h: 60, size: 52, font: 'mono', weight: 400, align: 'center' }), tx('Dash', { text: '–', x: 625, y: 598, w: 30, h: 60, size: 36, align: 'center', color: '#8a939b' }), tx('Score B', { bind: 'scoreB', x: 650, y: 600, w: 96, h: 60, size: 52, font: 'mono', weight: 400, align: 'center' }), tx('Period / timer', { bind: 'periodtimer', x: 540, y: 658, w: 200, h: 30, size: 22, align: 'center', color: '#ffd06a' })]) },

  { id: 'so-handle', cat: 'social', name: 'Follow us', make: () => {
    const h = tx('Handle', { bind: 'name', x: 126, y: 600, w: 560, h: 54, size: 34, font: 'sans', weight: 600 });
    return free([bx('Panel', { x: 60, y: 600, w: 420, h: 54, r: 27, fill: '#0e1012', o: .88, fit: { ids: [h.id], pad: 96 } }), el('Circle', { x: 66, y: 606, w: 42, h: 42, fill: '$accent' }), tx('At sign', { text: '@', x: 66, y: 604, w: 42, h: 42, size: 28, font: 'sans', weight: 600, align: 'center' }), h], { name: 'yourchannel', accent: '#7a3cc2' });
  } },
  { id: 'so-comment', cat: 'social', name: 'Viewer comment', make: () => free([bx('Panel', { x: 60, y: 480, w: 700, h: 180, r: 16, fill: '#f7f8f9' }), el('Picture', { x: 84, y: 504, w: 56, h: 56, fill: '$accent' }), tx('Viewer name', { bind: 'name', x: 156, y: 504, w: 580, h: 56, size: 30, weight: 700, color: '#10161b' }), tx('Comment', { bind: 'text', mode: 'wrap', valign: 'top', x: 84, y: 572, w: 652, h: 80, size: 26, font: 'sans', weight: 500, color: '#2b343b', lh: 1.25 })], { name: 'Viewer name', text: 'Paste a comment from the chat here.', accent: '#2f7df6' }) },
  { id: 'so-link', cat: 'social', name: 'Web address', make: () => {
    const a = tx('Address', { bind: 'name', x: 340, y: 620, w: 600, h: 56, size: 36, weight: 700, align: 'center', color: '#10161b' });
    return free([bx('Panel', { x: 440, y: 620, w: 400, h: 56, r: 6, fill: '$accent', fit: { ids: [a.id], pad: 60, center: true } }), a], { name: 'www.example.com', accent: '#ffd06a' });
  } },
  { id: 'so-live', cat: 'social', name: 'Live badge', make: () => free([bx('Panel', { x: 60, y: 44, w: 130, h: 48, r: 6, fill: '$accent' }), el('Dot', { x: 76, y: 60, w: 16, h: 16, fill: '#ffffff' }), tx('Label', { bind: 'label', x: 100, y: 44, w: 84, h: 48, size: 32, weight: 700, mode: 'shrink' })]) },

  { id: 'bl-empty', cat: 'blank', name: 'Empty canvas', edit: true, make: () => free([]) },
  { id: 'bl-text', cat: 'blank', name: 'One line of text', edit: true, make: () => free([tx('Text', { text: 'Your text', x: 140, y: 300, w: 1000, h: 120, size: 96, weight: 700, align: 'center', shadow: true })]) }
];
