import { describe, expect, it } from 'vitest';
import { MESSAGES } from './errors.js';
import { resolveLanguage, translate } from './i18n.js';

describe('resolveLanguage', () => {
  it('is English without a header, or with one it cannot serve', () => {
    expect(resolveLanguage(undefined)).toBe('en');
    expect(resolveLanguage('')).toBe('en');
    expect(resolveLanguage('fr-FR, de;q=0.8')).toBe('en');
    expect(resolveLanguage('*')).toBe('en');
    expect(resolveLanguage('nonsense;;;q=x')).toBe('en');
  });

  it('picks a supported language, ignoring case', () => {
    expect(resolveLanguage('pt-PT')).toBe('pt-PT');
    expect(resolveLanguage('PT-pt')).toBe('pt-PT');
    expect(resolveLanguage('en')).toBe('en');
  });

  it('serves a related variant by the language alone', () => {
    expect(resolveLanguage('pt')).toBe('pt-PT');
    expect(resolveLanguage('pt-BR')).toBe('pt-PT');
    expect(resolveLanguage('en-GB')).toBe('en');
  });

  it('prefers the highest quality, and the first of equals', () => {
    expect(resolveLanguage('en;q=0.5, pt-PT;q=0.9')).toBe('pt-PT');
    expect(resolveLanguage('pt-PT;q=0.5, en;q=0.9')).toBe('en');
    expect(resolveLanguage('pt-PT, en')).toBe('pt-PT');
    expect(resolveLanguage('en, pt-PT')).toBe('en');
  });

  it('skips languages the user refuses (q=0) and falls through to the next', () => {
    expect(resolveLanguage('pt-PT;q=0, en;q=0.1')).toBe('en');
    expect(resolveLanguage('fr, pt-PT;q=0.5')).toBe('pt-PT');
  });
});

describe('translate', () => {
  it('returns the English message as the catalogue has it, filling in the parameters', () => {
    expect(translate('todo.not_found', undefined, 'en')).toBe('Todo not found');
    expect(translate('label.name_taken', { name: 'Home' }, 'en')).toBe('Label "Home" already exists');
  });

  it('returns the Portuguese message, filling in the parameters', () => {
    expect(translate('todo.not_found', undefined, 'pt-PT')).toBe('Tarefa não encontrada');
    expect(translate('label.name_taken', { name: 'Casa' }, 'pt-PT')).toContain('Casa');
  });

  it('has a Portuguese message with the same placeholders for every code', () => {
    const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

    for (const [code, english] of Object.entries(MESSAGES)) {
      const portuguese = translate(code as keyof typeof MESSAGES, undefined, 'pt-PT');

      expect(portuguese, code).not.toBe('');
      expect(placeholders(portuguese), code).toEqual(placeholders(english));
    }
  });
});
