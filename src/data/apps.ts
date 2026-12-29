import type { ImageMetadata } from 'astro';
import comicSqueezerIcon from '../assets/apps/comic-squeezer.png';
import dogStoriesIcon from '../assets/apps/dog-stories.png';
import factRallyIcon from '../assets/apps/fact-rally.png';
import wordyGerdyIcon from '../assets/apps/wordy-gerdy.png';

export interface App {
  name: string;
  pitch: string;
  icon: ImageMetadata;
  website: string;
  /** Add once the app is live; until then the card says "Coming soon". */
  appStore?: string;
  googlePlay?: string;
  /** Runs on this website, so there is no store version to wait for. */
  inBrowser?: boolean;
}

/** Newest first. Adding an app is one more entry here. */
export const apps: App[] = [
  {
    name: 'Comic Squeezer',
    pitch: 'Makes digital comics much smaller, so more of them fit on your tablet. No uploads.',
    icon: comicSqueezerIcon,
    website: '/comic-squeezer/',
    inBrowser: true,
  },
  {
    name: 'Wordy Gerdy',
    pitch: 'Sight word flashcards for grades 1 to 5. Read it, hear it, find it, and earn stars.',
    icon: wordyGerdyIcon,
    website: '/wordy-gerdy/',
    appStore: 'https://apps.apple.com/app/wordy-gerdy/id6839054200',
  },
  {
    name: 'Fact Rally',
    pitch: 'A math facts race for grades 1 to 5. Answer fast, pass the cars, win the race.',
    icon: factRallyIcon,
    website: '/fact-rally/',
    appStore: 'https://apps.apple.com/app/fact-rally/id6839054383',
  },
  {
    name: 'Dog Stories',
    pitch: 'A merge game full of heartwarming stories about dogs and their people.',
    icon: dogStoriesIcon,
    website: 'https://dogstories.sillywillyapps.com',
    appStore: 'https://apps.apple.com/app/id6831840230',
  },
];

/** Show a "next app: coming someday" card after the real ones. */
export const showComingSomeday = true;
