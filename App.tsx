import React, {useEffect} from 'react';

import AppNavigator from './src/navigation/AppNavigator';
import {cleanupAbandonedEvidenceFiles} from './src/services/custody/evidenceFileService';

const App = () => {
  useEffect(() => { cleanupAbandonedEvidenceFiles().catch(() => undefined); }, []);
  return <AppNavigator />;
};

export default App;
