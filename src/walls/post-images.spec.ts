import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { isPostImage, postBody, postPreview } from './post-images';

const base = 'https://media.example.org';
const photo = (n: number) =>
  `${base}/images/posts/00000000-0000-4000-8000-00000000000${n}.webp`;

describe('wall post photos', () => {
  let previous: string | undefined;
  beforeEach(() => {
    previous = process.env.STORAGE_PUBLIC_BASE_URL;
    process.env.STORAGE_PUBLIC_BASE_URL = base;
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.STORAGE_PUBLIC_BASE_URL;
    else process.env.STORAGE_PUBLIC_BASE_URL = previous;
  });

  it('accepts only photos our upload endpoint stored for posts', () => {
    expect(isPostImage(photo(1))).toBe(true);
    expect(isPostImage(`${base}/images/photos/x.webp`)).toBe(false);
    expect(isPostImage(`${base}/images/posts/../photos/a.webp`)).toBe(false);
    expect(isPostImage('https://elsewhere.example/images/posts/a.webp')).toBe(
      false,
    );
  });

  it('allows words, photos or both, and trims the words', () => {
    expect(postBody('  Hello  ')).toEqual({ content: 'Hello', images: [] });
    expect(postBody('', [photo(1)])).toEqual({
      content: '',
      images: [photo(1)],
    });
    expect(postBody('Hi', [photo(1), photo(1), photo(2)])).toEqual({
      content: 'Hi',
      images: [photo(1), photo(2)],
    });
  });

  it('refuses an empty post, too many photos or a photo from elsewhere', () => {
    expect(() => postBody('  ')).toThrow(BadRequestException);
    expect(() =>
      postBody('Hi', [photo(1), photo(2), photo(3), photo(4), photo(5)]),
    ).toThrow('up to 4 photos');
    expect(() => postBody('Hi', ['https://elsewhere.example/a.png'])).toThrow(
      'Upload photos',
    );
  });

  it('describes a photo-only post in notifications', () => {
    expect(postPreview({ content: '', images: [photo(1)] })).toBe(
      'Shared a photo',
    );
    expect(postPreview({ content: '', images: [photo(1), photo(2)] })).toBe(
      'Shared 2 photos',
    );
    expect(postPreview({ content: 'x'.repeat(90) })).toHaveLength(78);
  });
});
