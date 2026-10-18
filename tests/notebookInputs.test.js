import { describe, it, expect } from 'vitest';
import { parseCells, collectInputDefaults } from '../web/src/notebook/cells';
import { renderInline } from '../shared/templating.js';

// O filtro do notebook abre no defaultValue literal do input — o mesmo com que o
// 📦 e o ☁ abrem — e a prosa enxerga {inputs.x.value} (antes: ⟨?⟩ no editor).
describe('notebook: filtros iniciais', () => {
  const PAGE = [
    '**{inputs.pais.value}** assina artigos.',
    '```sql opts\nselect 1 as value\n```',
    '<Dropdown name=pais data={opts} value=value title="País" defaultValue="Brasil"></Dropdown>',
    "<TextInput name=busca defaultValue='%'/>",
    '<Dropdown name=anos data={opts} value=value multiple=true defaultValue={[2024, 2025]}/>',
    '<Dropdown name=area data={opts} value=value/>',
  ].join('\n\n');

  it('lê o defaultValue literal de Dropdown e TextInput', () => {
    expect(collectInputDefaults(parseCells(PAGE))).toEqual({ pais: 'Brasil', busca: '%' });
  });

  it('defaultValue={expr} e input sem default ficam de fora', () => {
    const d = collectInputDefaults(parseCells(PAGE));
    expect(d.anos).toBeUndefined();
    expect(d.area).toBeUndefined();
  });

  it('a prosa interpola o input com o formato { value } do notebook', () => {
    expect(renderInline('**{inputs.pais.value}** assina', {}, {}, { pais: { value: 'Brasil' } })).toBe('**Brasil** assina');
  });
});
