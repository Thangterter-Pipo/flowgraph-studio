// @vitest-environment happy-dom
import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { CustomCombobox } from '../../src/ui/studio/nodes/base/CustomCombobox';
afterEach(() => {cleanup(); document.body.innerHTML = '';});

describe('CustomCombobox portal placement and keyboard behavior', () => {
  it('renders listbox in document.body outside transformed/clipped node', () => {
    const onChange = vi.fn();
    render(<div data-testid="clipped-node" style={{overflow:'hidden',transform:'scale(.5)'}}>
      <CustomCombobox id="model-picker" activeId="model-picker" onToggle={() => {}} 
        value="a" options={[{value:'a',label:'Model A'},{value:'b',label:'Model B'}]}
        onChange={onChange} label="Model"/>
    </div>);
    const list=screen.getByRole('listbox');
    expect(list.parentElement).toBe(document.body);
    expect(list.style.position).toBe('fixed');
    expect(list.classList.contains('flowgraph-combobox-portal')).toBe(true);
    expect(document.getElementById('model-picker-option-0')?.getAttribute('aria-selected')).toBe('true');
    fireEvent.click(document.getElementById('model-picker-option-1')!);
    expect(onChange).toHaveBeenCalledWith('b');
  });
  it('closes on Escape without committing a value', () => {
    const onToggle=vi.fn();
    const onChange=vi.fn();
    render(<CustomCombobox id="ratio-picker" activeId="ratio-picker" onToggle={onToggle}
      value="16:9" options={[{value:'16:9',label:'16:9'}]} onChange={onChange} label="Tỷ lệ"/>);
    fireEvent.keyDown(screen.getByRole('combobox'),{key:'Escape'});
    expect(onToggle).toHaveBeenCalledWith(null);
    expect(onChange).not.toHaveBeenCalled();
  });
});
