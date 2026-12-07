import * as actionTypes from './types';
import * as authService from '@/auth';
import { request } from '@/request';
import { disconnectSocket } from '@/socket';
import { rememberPortalAuth, forgetPortalAuth } from '@/auth/portalAuth';

export const login =
  ({ loginData }) =>
  async (dispatch) => {
    dispatch({
      type: actionTypes.REQUEST_LOADING,
    });
    const data = await authService.login({ loginData });

    if (data.success === true && data.result?.otpRequired) {
      dispatch({
        type: actionTypes.OTP_REQUIRED,
        payload: { email: data.result.email },
      });
    } else if (data.success === true) {
      const auth_state = {
        current: data.result,
        isLoggedIn: true,
        isLoading: false,
        isSuccess: true,
      };
      window.localStorage.setItem('auth', JSON.stringify(auth_state));
      window.localStorage.removeItem('isLogout');
      dispatch({
        type: actionTypes.REQUEST_SUCCESS,
        payload: data.result,
      });
    } else {
      dispatch({
        type: actionTypes.REQUEST_FAILED,
      });
    }
  };

export const loginWithPassword =
  ({ loginData }) =>
  async (dispatch) => {
    dispatch({
      type: actionTypes.REQUEST_LOADING,
    });
    const data = await authService.loginWithPassword({ loginData });

    if (data.success === true) {
      const auth_state = {
        current: data.result,
        isLoggedIn: true,
        isLoading: false,
        isSuccess: true,
      };
      window.localStorage.setItem('auth', JSON.stringify(auth_state));
      window.localStorage.removeItem('isLogout');
      dispatch({
        type: actionTypes.REQUEST_SUCCESS,
        payload: data.result,
      });
    } else {
      dispatch({
        type: actionTypes.REQUEST_FAILED,
      });
    }
  };

export const verifyOtp =
  ({ email, otp, remember, portal }) =>
  async (dispatch) => {
    dispatch({
      type: actionTypes.REQUEST_LOADING,
    });
    const data = await authService.verifyOtp({ email, otp, remember, portal });

    if (data.success === true) {
      const auth_state = {
        current: data.result,
        isLoggedIn: true,
        isLoading: false,
        isSuccess: true,
      };
      window.localStorage.setItem('auth', JSON.stringify(auth_state));
      rememberPortalAuth(auth_state); // the portal login is kept apart (2026-12-04)
      window.localStorage.removeItem('isLogout');
      dispatch({
        type: actionTypes.REQUEST_SUCCESS,
        payload: data.result,
      });
    } else {
      dispatch({
        type: actionTypes.OTP_FAILED,
      });
    }
  };

export const resendOtp =
  ({ email }) =>
  async () => {
    return authService.resendOtp({ email });
  };

export const cancelOtp = () => (dispatch) => {
  dispatch({ type: actionTypes.REQUEST_FAILED });
};

export const register =
  ({ registerData }) =>
  async (dispatch) => {
    dispatch({
      type: actionTypes.REQUEST_LOADING,
    });
    const data = await authService.register({ registerData });

    if (data.success === true) {
      dispatch({
        type: actionTypes.REGISTER_SUCCESS,
      });
    } else {
      dispatch({
        type: actionTypes.REQUEST_FAILED,
      });
    }
  };

export const verify =
  ({ userId, emailToken }) =>
  async (dispatch) => {
    dispatch({
      type: actionTypes.REQUEST_LOADING,
    });
    const data = await authService.verify({ userId, emailToken });

    if (data.success === true) {
      const auth_state = {
        current: data.result,
        isLoggedIn: true,
        isLoading: false,
        isSuccess: true,
      };
      window.localStorage.setItem('auth', JSON.stringify(auth_state));
      window.localStorage.removeItem('isLogout');
      dispatch({
        type: actionTypes.REQUEST_SUCCESS,
        payload: data.result,
      });
    } else {
      dispatch({
        type: actionTypes.REQUEST_FAILED,
      });
    }
  };

export const resetPassword =
  ({ resetPasswordData }) =>
  async (dispatch) => {
    dispatch({
      type: actionTypes.REQUEST_LOADING,
    });
    const data = await authService.resetPassword({ resetPasswordData });

    if (data.success === true) {
      const auth_state = {
        current: data.result,
        isLoggedIn: true,
        isLoading: false,
        isSuccess: true,
      };
      window.localStorage.setItem('auth', JSON.stringify(auth_state));
      window.localStorage.removeItem('isLogout');
      dispatch({
        type: actionTypes.REQUEST_SUCCESS,
        payload: data.result,
      });
    } else {
      dispatch({
        type: actionTypes.REQUEST_FAILED,
      });
    }
  };

export const logout = () => async (dispatch) => {
  // Logout inside a task demo login = leave the demo, keep the own login
  if (window.localStorage.getItem('demoSession')) {
    const { demoSession } = await import('@/auth/demoSession');
    demoSession.exit();
    return;
  }
  // Stop receiving this user's live call events before the next person logs
  // in on this tab (there is no page reload between the two).
  disconnectSocket();
  dispatch({
    type: actionTypes.LOGOUT_SUCCESS,
  });
  const result = window.localStorage.getItem('auth');
  const tmpAuth = JSON.parse(result);
  if (tmpAuth && tmpAuth.current && tmpAuth.current.portal === 'employee') forgetPortalAuth();
  const settings = window.localStorage.getItem('settings');
  const tmpSettings = JSON.parse(settings);
  window.localStorage.removeItem('auth');
  window.localStorage.removeItem('settings');
  window.localStorage.setItem('isLogout', JSON.stringify({ isLogout: true }));
  const data = await authService.logout();
  if (data.success === false) {
    const auth_state = {
      current: tmpAuth,
      isLoggedIn: true,
      isLoading: false,
      isSuccess: true,
    };
    window.localStorage.setItem('auth', JSON.stringify(auth_state));
    window.localStorage.setItem('settings', JSON.stringify(tmpSettings));
    window.localStorage.removeItem('isLogout');
    dispatch({
      type: actionTypes.LOGOUT_FAILED,
      payload: data.result,
    });
  } else {
    // on lgout success
  }
};

export const updateProfile =
  ({ entity, jsonData }) =>
  async (dispatch) => {
    let data = await request.updateAndUpload({ entity, id: '', jsonData });

    if (data.success === true) {
      dispatch({
        type: actionTypes.REQUEST_SUCCESS,
        payload: data.result,
      });
      const auth_state = {
        current: data.result,
        isLoggedIn: true,
        isLoading: false,
        isSuccess: true,
      };
      window.localStorage.setItem('auth', JSON.stringify(auth_state));
    }
  };

// Merge a few fields (e.g. a new photo) into the signed-in user without a
// new login — keeps the token and everything else (profile page, 2026-12-06).
export const mergeCurrentAdmin = (partial) => (dispatch, getState) => {
  const cur = (getState().auth && getState().auth.current) || {};
  // never lose the login token: take the one already saved in this browser
  // (a photo / name change must not touch the session itself)
  let saved = null;
  try {
    saved = JSON.parse(window.localStorage.getItem('auth') || 'null');
  } catch (e) {
    saved = null;
  }
  const token = (saved && saved.current && saved.current.token) || cur.token;
  if (!token) return; // not signed in here — nothing to merge into
  const next = { ...cur, ...partial, token };
  dispatch({ type: actionTypes.REQUEST_SUCCESS, payload: next });
  try {
    window.localStorage.setItem('auth', JSON.stringify({ current: next, isLoggedIn: true, isLoading: false, isSuccess: true }));
  } catch (e) {
    /* storage blocked — the store still has it */
  }
};
