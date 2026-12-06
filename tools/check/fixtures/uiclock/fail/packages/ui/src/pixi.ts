// PixiJS The frame-by-frame cycle is not allowed: Ticker, AnimatedSprite, autoStart: true (07b Section 4, Section 11.5.
import { Application, Ticker, AnimatedSprite as Sprite } from 'pixi.js'; // expect: E-02, E-02

const ticker = new Ticker(); // expect: E-02
class Fancy extends AnimatedSprite {} // expect: E-02
export const kinds = [Application, Sprite, ticker, Fancy, PIXI.Ticker]; // expect: E-02
export const options = { autoStart: true }; // expect: E-02

export function start(app: { autoStart: boolean }): void {
  app.autoStart = true; // expect: E-02
}

export const fine = { autoStart: false };
