// The units module: oilfield by default, metric for display only.

import { describe, expect, it } from 'vitest';
import { formatter, num, radioValue, signed } from '../../src/ui/format';

describe('numbers', () => {
  it('use Canadian English separators and never show -0', () => {
    expect(num(4500)).toBe('4,500');
    expect(num(11.564, 2)).toBe('11.56');
    expect(num(-0.001, 1)).toBe('0.0');
    expect(signed(2.5, 1)).toBe('+2.5');
    expect(signed(0.01, 1)).toBe('0.0');
    expect(signed(-3, 1)).toBe('-3.0');
  });

  it('show money with a sign in front of the dollar', () => {
    const f = formatter('oilfield');
    expect(f.money(41936)).toBe('$41,936');
    expect(f.money(-1200)).toBe('-$1,200');
    expect(f.moneyPerDepth(91.4)).toBe('$91/ft');
    expect(formatter('metric').moneyPerDepth(91.4)).toBe('$300/m');
  });
});

describe('oilfield units', () => {
  const f = formatter('oilfield');
  it('are ft, ppg, psi, bbl, gpm, klb and °F', () => {
    expect(f.full(f.depth, 4500)).toBe('4,500 ft');
    expect(f.full(f.density, 11.3)).toBe('11.30 ppg');
    expect(f.full(f.pressure, 2705)).toBe('2,705 psi');
    expect(f.full(f.volume, 12.34)).toBe('12.3 bbl');
    expect(f.full(f.gain, 5)).toBe('+5.0 bbl');
    expect(f.full(f.flow, 850)).toBe('850 gpm');
    expect(f.full(f.weight, 35)).toBe('35 klb');
    expect(f.full(f.temperature, 120)).toBe('120 °F');
  });
});

describe('the metric switch', () => {
  const f = formatter('metric');
  it('converts for display: m, kg/m³, kPa, m³, L/min, kdaN, °C', () => {
    expect(f.full(f.depth, 1000)).toBe('305 m');
    expect(f.full(f.density, 10)).toBe('1,198 kg/m³');
    expect(f.full(f.pressure, 1000)).toBe('6,895 kPa');
    expect(f.full(f.volume, 10)).toBe('1.59 m³');
    expect(f.full(f.flow, 850)).toBe('3,218 L/min');
    expect(f.full(f.weight, 35)).toBe('15.6 kdaN');
    expect(f.full(f.temperature, 212)).toBe('100 °C');
    expect(f.full(f.rate, 100)).toBe('30 m/hr');
  });

  it('reaches radio lines too, by the value names the sim uses', () => {
    expect(radioValue(f, 'depthFt', 4600)).toBe('1,402 m');
    expect(radioValue(f, 'ppg', 11.5)).toBe('1,378 kg/m³');
    expect(radioValue(formatter('oilfield'), 'pct', 25.4)).toBe('25%');
    expect(radioValue(f, 'name', 'shale')).toBe('shale');
  });
});
