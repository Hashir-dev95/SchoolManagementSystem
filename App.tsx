import React, {useEffect} from 'react';

import AppNavigator from './src/navigation/AppNavigator';
import {cleanupAbandonedEvidenceFiles} from './src/services/custody/evidenceFileService';
import {cleanupAbandonedReviewerDocuments} from './src/services/api/apiClient';
import {LocalizationProvider} from './src/context/LocalizationContext';

const App = () => {
  useEffect(() => { cleanupAbandonedEvidenceFiles().catch(() => undefined); cleanupAbandonedReviewerDocuments().catch(() => undefined); }, []);
  return <LocalizationProvider><AppNavigator /></LocalizationProvider>;
};

export default App;
