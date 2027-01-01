import ps3Image from '../assets/ps3.svg';
import ps4Image from '../assets/ps4.svg';
import ps5Image from '../assets/ps5.svg';
import { PlaystationType } from '../types';

export const CONSOLE_IMAGES: Record<PlaystationType, string> = {
  PS3: ps3Image,
  PS4: ps4Image,
  PS5: ps5Image,
};

export function getConsoleImage(type?: string | null): string {
  if (type === 'PS3' || type === 'PS4' || type === 'PS5') {
    return CONSOLE_IMAGES[type];
  }

  return ps5Image;
}
