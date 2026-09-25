import { useEffect, useRef } from 'react';

/**
 * A ref that always holds the value from the latest render. An async handler reads it
 * after an await to see current state, where its own closure would only see the state
 * from when it started.
 */
export function useLatest<T>(value: T) {
    const ref = useRef(value);
    useEffect(() => {
        ref.current = value;
    });
    return ref;
}
