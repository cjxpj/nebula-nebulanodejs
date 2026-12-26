function add(a, b) {
  return a + b;
}

function runCallback(value, fn) {
  return fn(value);
}

function getObject() {
  return { 名称: '星云', 列表: [1, 2, 3] };
}

function 加(a, b) {
  return a + b;
}

function 运行回调(值, 回调) {
  return 回调(值);
}

function 定时通知(名称, 值) {
  setTimeout(() => {
    globalThis.nebula.call(名称, 值);
  }, 20);
  return true;
}

module.exports = { add, runCallback, getObject, 加, 运行回调, 定时通知 };
