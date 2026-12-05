import { Navigate, useSearchParams } from 'react-router-dom';

export default function EventAttendancePage() {
  const [searchParams] = useSearchParams();
  const params = new URLSearchParams(searchParams);
  params.set('tab', 'events');
  return <Navigate to={`/dashboard/attendance?${params}`} replace />;
}
