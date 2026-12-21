import axios from 'axios';

const DEVICE_KEY = 'ot_device_id';
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function randomId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = new Uint8Array(32);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < 32; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, (b) => ALNUM[b % ALNUM.length]).join('');
}

let memoryId: string | null = null;

/** Stable per-browser id sent as `x-device-id`; created once and kept in localStorage. */
export function getDeviceId(): string {
    try {
        const saved = localStorage.getItem(DEVICE_KEY);
        if (saved) return saved;
        const id = randomId();
        localStorage.setItem(DEVICE_KEY, id);
        return id;
    } catch {
        // localStorage blocked (private mode): keep one id for this page load.
        return (memoryId ??= randomId());
    }
}

const api = axios.create({
    baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api',
    headers: {
        'Content-Type': 'application/json',
    },
});

api.interceptors.request.use((config) => {
    config.headers.set('x-device-id', getDeviceId());
    return config;
});

export default api;
