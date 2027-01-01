import { Doors } from '../home/Doors.tsx';
import { FourWays } from '../home/FourWays.tsx';
import { HowFar } from '../home/HowFar.tsx';
import { Measured } from '../home/Measured.tsx';
import { Sheets } from '../home/Sheets.tsx';
import { Story } from '../home/Story.tsx';
import { useI18n } from '../i18n/index.tsx';
import '../home/home.css';

const CODE = 'https://github.com/Akshit-Thapliyal/kitnidoor';

/** What a visitor without an account sees first. */
export function LandingPage() {
  const { t } = useI18n();
  return (
    <div className="home">
      <HowFar />
      <FourWays />
      <Story />
      <Sheets />
      <Measured />
      <Doors />
      {/* The margin of a printed map: what it shows, how, and from whom. */}
      <footer className="margin">
        <p className="margin-name">{t('home.sheetName')}</p>
        <p>{t('home.projection')}</p>
        <p>
          <a href="https://www.openstreetmap.org/copyright">{t('city.osm')}</a>. {t('home.sources')}
        </p>
        <p>
          <a href={CODE}>{t('landing.code')}</a>
        </p>
      </footer>
    </div>
  );
}
