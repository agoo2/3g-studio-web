"""Web workers are isolated. Bound large raster allocations before asking Agg."""
def guard(need_mib=0):
    if need_mib > 1150:
        raise MemoryError("저장할 이미지의 크기나 DPI를 낮춰 주세요.")
