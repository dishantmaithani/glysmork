"""
Compact storage for the AI vectors of a profile's interests and expertise.

They used to be JSON text on the Profile row (about 300 KB per person), so every request that
touched a profile loaded them, and one Smart Search held up to 300 people's vectors as Python
numbers (almost 1 GB). Now they are packed 32-bit floats in their own table, loaded only by the
search code, a few dozen people at a time.
"""
import struct

import numpy as np


def to_matrix(value):
    """list of vectors, one flat vector or an array -> float32 array (items, size), or None."""
    if value is None or len(value) == 0:
        return None
    if isinstance(value, np.ndarray):
        m = value.astype(np.float32, copy=False)
        return m.reshape(1, -1) if m.ndim == 1 else m
    if isinstance(value[0], (list, tuple, np.ndarray)):
        rows = [np.asarray(v, dtype=np.float32) for v in value if v is not None and len(v)]
        if not rows:
            return None
        size = len(rows[0])
        rows = [r for r in rows if len(r) == size]   # never mix vectors of different models
        return np.stack(rows)
    return np.asarray(value, dtype=np.float32).reshape(1, -1)


def pack(value):
    m = to_matrix(value)
    return b'' if m is None else struct.pack('<I', m.shape[1]) + m.astype('<f4').tobytes()


def unpack(data):
    """bytes -> float32 array (items, size), or [] when there is nothing stored."""
    data = bytes(data or b'')
    if len(data) <= 4:
        return []
    size = struct.unpack('<I', data[:4])[0]
    return np.frombuffer(data, dtype='<f4', offset=4).reshape(-1, size)


BATCH = 25


def with_vectors(profiles, batch=BATCH):
    """Yield profiles with their vectors ready, loading and dropping them batch by batch."""
    group = []

    def flush():
        missing = [p for p in group if hasattr(p, '_load_vectors') and p.pk and p._vectors is None]
        found = {}
        if missing:
            from users.models import ProfileVectors
            found = {v.profile_id: v for v in ProfileVectors.objects.filter(profile_id__in=[p.pk for p in missing])}
        for p in missing:
            v = found.get(p.pk)
            p._vectors = {'interests_embedding': unpack(v.interests) if v else [],
                          'expertise_embedding': unpack(v.expertise) if v else []}
        for p in group:
            yield p
        for p in missing:
            p._vectors = None

    for p in profiles:
        group.append(p)
        if len(group) >= batch:
            yield from flush()
            group = []
    if group:
        yield from flush()
