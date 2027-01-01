import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import { useI18n } from '../i18n/index.tsx';
import { StoryDrawing } from './StoryDrawing.tsx';

const STEPS = [1, 2, 3, 4] as const;

/** How a bus line is found in the rides of phones. The drawing stays while the steps go by. */
export function Story() {
  const { t } = useI18n();
  const list = useRef<HTMLOListElement>(null);
  const [step, setStep] = useState(0);
  useEffect(() => {
    const items = [...(list.current?.children ?? [])];
    // A step counts as read when it crosses the middle of the screen.
    const seen = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting) setStep(items.indexOf(target));
        }
      },
      { rootMargin: '-55% 0px -44% 0px' },
    );
    for (const item of items) seen.observe(item);
    return () => seen.disconnect();
  }, []);
  return (
    <section className="story" aria-labelledby="story">
      <header>
        <h2 id="story">{t('home.story')}</h2>
        <p>{t('home.storyText')}</p>
      </header>
      <div className="story-drawing">
        <StoryDrawing step={step} />
        <p>{t('home.storyNote')}</p>
      </div>
      <ol ref={list}>
        {STEPS.map((each, at) => (
          <li key={each} data-now={at === step}>
            <h3>{t(`landing.step${each}`)}</h3>
            <p>{t(`landing.step${each}Text`)}</p>
            {each === 4 && (
              <Link className="button primary" to="/dehradun/ride">
                {t('landing.share')}
                <Icon name="forward" />
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
