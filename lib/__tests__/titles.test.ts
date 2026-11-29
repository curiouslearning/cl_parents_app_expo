/** The name shown for a game or book in Settings (UISPEC S6.2; TESTSPEC §3.29). */
import { contentTitle } from '../titles';

describe('contentTitle', () => {
  it('shows a book by its own name', () => {
    expect(contentTitle('Curious Reader Web Player — the-lost-doll — English')).toBe('The lost doll');
    expect(contentTitle('Web Player — friends — English')).toBe('Friends');
    expect(contentTitle('Web Player – i_am-not-afraid – Hausa')).toBe('I am not afraid');
  });

  it('shows a game by its engine name', () => {
    expect(contentTitle('Feed The Monster — English')).toBe('Feed The Monster');
    expect(contentTitle('Feed The Monster')).toBe('Feed The Monster');
  });

  it('copes with nothing', () => {
    expect(contentTitle('')).toBe('');
    expect(contentTitle(null)).toBe('');
    expect(contentTitle(undefined)).toBe('');
  });
});
