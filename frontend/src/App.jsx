import { lazy, Suspense } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import Landing from './pages/Landing';

// Owner and order pages load on demand so the landing page stays light.
const Print = lazy(() => import('./pages/Print'));
const Track = lazy(() => import('./pages/Track'));
const OwnerLogin = lazy(() => import('./pages/OwnerLogin'));
const OwnerDashboard = lazy(() => import('./pages/OwnerDashboard'));

function NotFound() {
  return (
    <section className="section wrap" style={{ paddingTop: 180, minHeight: '70vh' }}>
      <p className="eyebrow">404</p>
      <h1 className="title" style={{ marginTop: 12 }}>This page does not exist.</h1>
      <p className="lead" style={{ marginTop: 16 }}>It may have been burned after printing. Just kidding, the link is wrong.</p>
      <Link to="/" className="btn btn-lg" style={{ marginTop: 32 }}>Back home</Link>
    </section>
  );
}

const Loading = () => <div style={{ minHeight: '100vh' }} aria-busy="true" />;

export default function App() {
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Landing />} />
          <Route path="/print" element={<Print />} />
          <Route path="/track" element={<Track />} />
          <Route path="/track/:orderId" element={<Track />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="/owner/login" element={<OwnerLogin />} />
        <Route path="/owner/dashboard" element={<OwnerDashboard />} />
      </Routes>
    </Suspense>
  );
}
