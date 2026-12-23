// Runs before the app is packed: compiles the C++ video engine and fetches the pinned FFmpeg.
'use strict';
module.exports = async ctx => { require('./build-engine.js')(); await require('./get-ffmpeg.js')(ctx); };
