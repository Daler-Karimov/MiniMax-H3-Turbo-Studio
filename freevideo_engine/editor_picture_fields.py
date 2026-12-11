"""Sparse project fields using the renderer's authoritative normalization."""
from .editor_picture import COLOR_DEFAULTS, _color_fields, _fields

PICTURE_KEYS = ('fit', 'crop_left', 'crop_top', 'crop_right', 'crop_bottom',
                'flip_h', 'flip_v', 'rotate', 'scale', 'offset_x', 'offset_y')
COLOR_KEYS = tuple(key for key, *_ in COLOR_DEFAULTS)


def picture_fields(value):
    result = {key: item for key, item, default in zip(PICTURE_KEYS, _fields(value), _fields({}))
              if item != default}
    for key, item in zip(COLOR_KEYS, _color_fields(value)):
        if item != 0:
            result[key] = item
    return result
