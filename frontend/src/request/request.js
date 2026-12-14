import axios from 'axios';
import { API_BASE_URL } from '@/config/serverApiConfig';

import errorHandler from './errorHandler';
import successHandler from './successHandler';
import storePersist from '@/redux/storePersist';

function findKeyByPrefix(object, prefix) {
  for (var property in object) {
    if (object.hasOwnProperty(property) && property.toString().startsWith(prefix)) {
      return property;
    }
  }
}

function includeToken() {
  axios.defaults.baseURL = API_BASE_URL;

  axios.defaults.withCredentials = true;
  const auth = storePersist.get('auth');

  if (auth) {
    axios.defaults.headers.common['Authorization'] = `Bearer ${auth.current.token}`;
  }
}

const IN_FLIGHT_GET = new Map();

const request = {
  create: async ({ entity, jsonData }) => {
    try {
      includeToken();
      const response = await axios.post(entity + '/create', jsonData);
      successHandler(response, {
        notifyOnSuccess: true,
        notifyOnFailed: true,
      });
      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },
  createAndUpload: async ({ entity, jsonData }) => {
    try {
      includeToken();
      const response = await axios.post(entity + '/create', jsonData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      successHandler(response, {
        notifyOnSuccess: true,
        notifyOnFailed: true,
      });
      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },
  read: async ({ entity, id }) => {
    try {
      includeToken();
      const response = await axios.get(entity + '/read/' + id);
      successHandler(response, {
        notifyOnSuccess: false,
        notifyOnFailed: true,
      });
      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },
  // `notify` defaults to true (unchanged behavior for every existing call
  // site) — pass `notify: false` for a bulk loop of updates (e.g. assigning
  // 30 leads at once) so it doesn't pop 30 separate success toasts; show one
  // summary toast yourself once the whole batch settles instead.
  update: async ({ entity, id, jsonData, notify = true }) => {
    try {
      includeToken();
      const response = await axios.patch(entity + '/update/' + id, jsonData);
      successHandler(response, {
        notifyOnSuccess: notify,
        notifyOnFailed: true,
      });
      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },
  updateAndUpload: async ({ entity, id, jsonData }) => {
    try {
      includeToken();
      const response = await axios.patch(entity + '/update/' + id, jsonData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      successHandler(response, {
        notifyOnSuccess: true,
        notifyOnFailed: true,
      });
      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },

  delete: async ({ entity, id }) => {
    try {
      includeToken();
      const response = await axios.delete(entity + '/delete/' + id);
      successHandler(response, {
        notifyOnSuccess: true,
        notifyOnFailed: true,
      });
      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },

  filter: async ({ entity, options = {}, signal }) => {
    let filter = options.filter ? 'filter=' + options.filter : '';
    let equal = options.equal ? '&equal=' + options.equal : '';
    let query = `?${filter}${equal}`;
    const cacheKey = `${entity}/filter${query}`;
    const canDedupe = !signal;
    if (canDedupe && IN_FLIGHT_GET.has(cacheKey)) return IN_FLIGHT_GET.get(cacheKey);
    const p = (async () => {
      try {
        includeToken();
        const response = await axios.get(cacheKey, { signal });
        successHandler(response, {
          notifyOnSuccess: false,
          notifyOnFailed: false,
        });
        return response.data;
      } catch (error) {
        return errorHandler(error);
      } finally {
        if (canDedupe) IN_FLIGHT_GET.delete(cacheKey);
      }
    })();
    if (canDedupe) IN_FLIGHT_GET.set(cacheKey, p);
    return p;
  },

  search: async ({ entity, options = {}, signal }) => {
    try {
      includeToken();
      let query = '?';
      for (var key in options) {
        query += key + '=' + options[key] + '&';
      }
      query = query.slice(0, -1);
      const response = await axios.get(entity + '/search' + query, { signal });

      successHandler(response, {
        notifyOnSuccess: false,
        notifyOnFailed: false,
      });
      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },

  list: async ({ entity, options = {}, signal }) => {
    let query = '?';
    for (var key in options) {
      query += key + '=' + options[key] + '&';
    }
    query = query.slice(0, -1);
    const cacheKey = `${entity}/list${query}`;
    const canDedupe = !signal;
    if (canDedupe && IN_FLIGHT_GET.has(cacheKey)) return IN_FLIGHT_GET.get(cacheKey);
    const p = (async () => {
      try {
        includeToken();
        const response = await axios.get(cacheKey, { signal });

        successHandler(response, {
          notifyOnSuccess: false,
          notifyOnFailed: false,
        });
        return response.data;
      } catch (error) {
        return errorHandler(error);
      } finally {
        if (canDedupe) IN_FLIGHT_GET.delete(cacheKey);
      }
    })();
    if (canDedupe) IN_FLIGHT_GET.set(cacheKey, p);
    return p;
  },
  listAll: async ({ entity, options = {}, signal }) => {
    let query = '?';
    for (var key in options) {
      query += key + '=' + options[key] + '&';
    }
    query = query.slice(0, -1);
    const cacheKey = `${entity}/listAll${query}`;
    const canDedupe = !signal;
    if (canDedupe && IN_FLIGHT_GET.has(cacheKey)) return IN_FLIGHT_GET.get(cacheKey);
    const p = (async () => {
      try {
        includeToken();
        const response = await axios.get(cacheKey, { signal });

        successHandler(response, {
          notifyOnSuccess: false,
          notifyOnFailed: false,
        });
        return response.data;
      } catch (error) {
        return errorHandler(error);
      } finally {
        if (canDedupe) IN_FLIGHT_GET.delete(cacheKey);
      }
    })();
    if (canDedupe) IN_FLIGHT_GET.set(cacheKey, p);
    return p;
  },

  post: async ({ entity, jsonData }) => {
    try {
      includeToken();
      const response = await axios.post(entity, jsonData);

      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },
  get: async ({ entity, signal }) => {
    const canDedupe = !signal && typeof entity === 'string';
    if (canDedupe && IN_FLIGHT_GET.has(entity)) {
      return IN_FLIGHT_GET.get(entity);
    }
    const p = (async () => {
      try {
        includeToken();
        const response = await axios.get(entity, { signal });
        return response.data;
      } catch (error) {
        return errorHandler(error);
      } finally {
        if (canDedupe) IN_FLIGHT_GET.delete(entity);
      }
    })();
    if (canDedupe) IN_FLIGHT_GET.set(entity, p);
    return p;
  },
  patch: async ({ entity, jsonData }) => {
    try {
      includeToken();
      const response = await axios.patch(entity, jsonData);
      successHandler(response, {
        notifyOnSuccess: true,
        notifyOnFailed: true,
      });
      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },
  del: async ({ entity }) => {
    try {
      includeToken();
      const response = await axios.delete(entity);
      successHandler(response, {
        notifyOnSuccess: true,
        notifyOnFailed: true,
      });
      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },

  upload: async ({ entity, id, jsonData }) => {
    try {
      includeToken();
      const response = await axios.patch(entity + '/upload/' + id, jsonData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      successHandler(response, {
        notifyOnSuccess: true,
        notifyOnFailed: true,
      });
      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },

  source: () => {
    const CancelToken = axios.CancelToken;
    const source = CancelToken.source();
    return source;
  },

  summary: async ({ entity, options = {}, signal }) => {
    try {
      includeToken();
      let query = '?';
      for (var key in options) {
        query += key + '=' + options[key] + '&';
      }
      query = query.slice(0, -1);
      const response = await axios.get(entity + '/summary' + query, { signal });

      successHandler(response, {
        notifyOnSuccess: false,
        notifyOnFailed: false,
      });

      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },

  mail: async ({ entity, jsonData }) => {
    try {
      includeToken();
      const response = await axios.post(entity + '/mail/', jsonData);
      successHandler(response, {
        notifyOnSuccess: true,
        notifyOnFailed: true,
      });
      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },

  convert: async ({ entity, id }) => {
    try {
      includeToken();
      const response = await axios.get(`${entity}/convert/${id}`);
      successHandler(response, {
        notifyOnSuccess: true,
        notifyOnFailed: true,
      });
      return response.data;
    } catch (error) {
      return errorHandler(error);
    }
  },
};
export default request;
