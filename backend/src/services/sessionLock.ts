import type { Request } from "express";
import { HttpError } from "../errors/httpError.js";

// Use a shared lock if multiple backend processes share the session store.
const sessionLocks = new Map<string, Promise<void>>();

export async function withSessionLock<T>(
  request: Request,
  operation: () => Promise<T>,
): Promise<T> {
  const sessionId = request.sessionID;
  const previous = sessionLocks.get(sessionId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => current);
  sessionLocks.set(sessionId, queued);

  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (sessionLocks.get(sessionId) === queued) {
      sessionLocks.delete(sessionId);
    }
  }
}

export function reloadSession(request: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.reload((error) => {
      if (
        error instanceof Error &&
        error.message === "failed to load session"
      ) {
        reject(new HttpError(401, "Session expired."));
      } else if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
}

export async function reloadSessionIfPresent(request: Request): Promise<void> {
  const storedSession = await new Promise<boolean>((resolve, reject) => {
    request.sessionStore.get(request.sessionID, (error, session) => {
      if (error) reject(error);
      else resolve(Boolean(session));
    });
  });

  if (storedSession) {
    await reloadSession(request);
  }
}

export function saveSession(request: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.save((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}
