/* Role views, as on the web dashboard. This is a view setting, not a sign-in. */
export const VIEWS = ['dashboard', 'sensor', 'papers', 'timeline', 'alerts', 'integrity', 'calibration', 'map', 'settings'];
export const ROLES = {
  demo: { name: 'All views', views: VIEWS, can: ['sim', 'record', 'ack', 'escalate', 'tamper', 'export', 'calibrate'] },
  invigilator: { name: 'Invigilator', views: ['dashboard', 'sensor', 'papers', 'alerts', 'calibration', 'settings'], can: ['sim', 'record', 'ack', 'calibrate'] },
  office: { name: 'Exam office', views: ['dashboard', 'papers', 'timeline', 'alerts', 'integrity', 'map', 'settings'], can: ['record', 'ack', 'escalate', 'export'] },
  faculty: { name: 'Faculty', views: ['dashboard', 'sensor', 'papers', 'timeline', 'alerts', 'settings'], can: ['sim', 'record', 'export'] },
  auditor: { name: 'Auditor', views: ['papers', 'timeline', 'alerts', 'integrity', 'map', 'settings'], can: ['tamper', 'export'] }
};
