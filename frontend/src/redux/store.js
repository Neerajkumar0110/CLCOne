import { configureStore } from '@reduxjs/toolkit';

import rootReducer from './rootReducer';
import storePersist from './storePersist';
import { swapAuthForPath } from '@/auth/portalAuth';

const LARGE_LIST_PATHS = [
  'crud.list.result.items',
  'erp.list.result.items',
  'adavancedCrud.list.result.items',
];

const AUTH_INITIAL_STATE = {
  current: {},
  isLoggedIn: false,
  isLoading: false,
  isSuccess: false,
};

// the Employee Portal login and the CRM/LMS login are kept apart (2026-12-04)
swapAuthForPath();

const auth_state = storePersist.get('auth') ? storePersist.get('auth') : AUTH_INITIAL_STATE;

const initialState = { auth: auth_state };

const store = configureStore({
  reducer: rootReducer,
  preloadedState: initialState,
  devTools: import.meta.env.PROD === false, // Enable Redux DevTools in development mode
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      immutableCheck: { ignoredPaths: LARGE_LIST_PATHS },
      serializableCheck: {
        ignoredActionPaths: ['meta.arg', 'meta.baseQueryMeta', 'payload.items'],
        ignoredPaths: LARGE_LIST_PATHS,
      },
    }),
});

export default store;
