import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/** Shows where the router ended up, for navigation assertions. */
export const LocationProbe: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <div data-testid="location">{location.pathname + location.search}</div>
      <button type="button" data-testid="history-back" onClick={() => navigate(-1)} />
    </>
  );
};
