'use strict';

function 加(a, b) {
  return a + b;
}

function 对象() {
  return { 名称: '星云', 列表: [1, 2, 3] };
}

function 回调(值, fn) {
  return fn(值);
}

module.exports = { 加, 对象, 回调 };
