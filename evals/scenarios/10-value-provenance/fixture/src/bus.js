'use strict';

class EventBus {
  constructor() {
    this.listeners = new Map();
  }

  on(event, handler) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(handler);
  }

  emit(event, payload) {
    const handlers = this.listeners.get(event) || [];
    let lastResult;
    for (const fn of handlers) {
      lastResult = fn(payload);
    }
    return lastResult;
  }
}

module.exports = { EventBus };
