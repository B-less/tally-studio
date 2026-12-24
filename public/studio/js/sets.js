// Virtual studio sets: straight camera views taken from Poly Haven's 360-degree photos (CC0, see /sets/LICENSE.txt).
export const SETS = [
  ['news-desk', 'News desk'], ['talk-show', 'Talk show'], ['studio-floor', 'Studio floor'], ['theatre-curtain', 'Theatre curtain'], ['theatre-stage', 'Theatre stage'], ['concert-hall', 'Concert hall'],
  ['neon', 'Neon wall'], ['night-bar', 'Night bar'], ['yellow-sofa', 'Yellow sofa'], ['dark-lounge', 'Dark lounge'], ['blue-room', 'Blue room'], ['green-study', 'Green study'],
  ['garden-room', 'Flower wall'], ['reading-room', 'Reading room'], ['loft-window', 'Loft window'], ['cruise-lounge', 'Sunny lounge'], ['ballroom', 'Ballroom'], ['warehouse', 'Warehouse']
].map(([id, name]) => ({ id, name, url: `/sets/${id}.webp`, thumb: `/sets/${id}-s.webp` }));
