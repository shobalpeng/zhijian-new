import { Route } from 'react-router-dom';
import { ProtectedRoute } from '@/components/protected-route';
import { AppShell } from '@/components/layout';
import { TravelPage } from './Travel';
import { TripDetailPage } from './TripDetail';

export const routes = (
  <Route element={<ProtectedRoute />}>
    <Route path="/" element={<AppShell />}>
      <Route path="travel" element={<TravelPage />} />
      <Route path="travel/trips/:id" element={<TripDetailPage />} />
    </Route>
  </Route>
);
