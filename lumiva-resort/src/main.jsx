import { lazy, StrictMode, Suspense, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { css } from './lib/css.js';
import { ContentProvider } from './lib/content.jsx';
import { Btn, Failed, Loading, Title } from './ui/base.jsx';
import { Page } from './ui/layout.jsx';
import Home from './pages/Home.jsx';
import './styles.css';

const page = (load) => { const P = lazy(load); return <P />; };
const PAGES = [
  ['/room/:id', page(() => import('./pages/Room.jsx'))], ['/booking', page(() => import('./pages/Booking.jsx'))], ['/my-booking', page(() => import('./pages/MyBooking.jsx'))], ['/club', page(() => import('./pages/Club.jsx'))],
  ['/services', page(() => import('./pages/Services.jsx'))], ['/gastronomy', page(() => import('./pages/Gastronomy.jsx'))], ['/events', page(() => import('./pages/Events.jsx'))], ['/kids', page(() => import('./pages/Kids.jsx'))], ['/gallery', page(() => import('./pages/Gallery.jsx'))],
];
/** Новая страница — наверх; ссылка с #разделом — к разделу */
function Scroll() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    const el = hash && document.getElementById(hash.slice(1));
    if (el) el.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}
const NotFound = () => <Page title="Страница не найдена"><div style={css('max-width:700px;margin:0 auto;padding:100px 32px;text-align:center')}><Title as="h1" size={48}>Такой страницы нет</Title><Btn to="/" style="margin-top:26px">На главную</Btn></div></Page>;
const start = (error, retry) => <div style={css('max-width:560px;margin:0 auto;padding:22vh 24px')}>{error ? <Failed error={error} retry={retry} /> : <Loading />}</div>;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ContentProvider fallback={start}>
        <Scroll />
        <Suspense fallback={<Loading />}>
          <Routes><Route path="/" element={<Home />} />{PAGES.map(([path, el]) => <Route key={path} path={path} element={el} />)}<Route path="*" element={<NotFound />} /></Routes>
        </Suspense>
      </ContentProvider>
    </BrowserRouter>
  </StrictMode>,
);
