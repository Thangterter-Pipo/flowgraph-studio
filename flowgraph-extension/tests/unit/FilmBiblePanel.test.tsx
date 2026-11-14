// @vitest-environment happy-dom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FilmBiblePanel } from '../../src/ui/studio/FilmBiblePanel';
import { readFilmBible } from '../../src/agent/filmBible';

const projectId='film-project-demo';
beforeEach(()=>{localStorage.clear();});
afterEach(()=>{cleanup();});
describe('Film Bible UI editor',()=>{
  it('saves project and style fields with revision, switching sections',()=>{
    render(React.createElement(FilmBiblePanel,{projectId,onClose:vi.fn()}));
    fireEvent.change(screen.getByLabelText('Tên phim'),{target:{value:'Neon Road'}});
    fireEvent.change(screen.getByLabelText('Ý tưởng một câu'),{target:{value:'A futuristic sports car'}});
    fireEvent.click(screen.getByText('Lưu thay đổi'));
    expect(readFilmBible(projectId).project.title).toBe('Neon Road');
    fireEvent.change(screen.getByLabelText('Chọn phần Film Bible'),{target:{value:'style'}});
    fireEvent.change(screen.getByLabelText('Phong cách hình ảnh'),{target:{value:'Rainy cyberpunk'}});
    fireEvent.click(screen.getByText('Lưu thay đổi'));
    expect(readFilmBible(projectId).style.visual).toBe('Rainy cyberpunk');
    expect(readFilmBible(projectId).revision).toBe(2);
  });
  it('creates and edits a character without writing another project',()=>{
    render(React.createElement(FilmBiblePanel,{projectId,onClose:vi.fn()}));
    fireEvent.change(screen.getByLabelText('Chọn phần Film Bible'),{target:{value:'characters'}});
    fireEvent.change(screen.getByLabelText('Mã mục Film Bible'),{target:{value:'lead'}});
    fireEvent.change(screen.getByLabelText('Tên mục Film Bible'),{target:{value:'Mai'}});
    fireEvent.change(screen.getByLabelText('Mô tả mục Film Bible'),{target:{value:'Black coat, red scarf'}});
    fireEvent.click(screen.getByText('Lưu thay đổi'));
    expect(readFilmBible(projectId).characters).toMatchObject([{id:'lead',name:'Mai',description:'Black coat, red scarf'}]);
    expect(readFilmBible('other-project').characters).toEqual([]);
  });
  it('closes explicitly and does not save unsaved text',()=>{
    const onClose=vi.fn();
    render(React.createElement(FilmBiblePanel,{projectId,onClose}));
    fireEvent.change(screen.getByLabelText('Tên phim'),{target:{value:'Uncommitted'}});
    fireEvent.click(screen.getByLabelText('Đóng Film Bible'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(readFilmBible(projectId).project.title).toBe('');
  });
});