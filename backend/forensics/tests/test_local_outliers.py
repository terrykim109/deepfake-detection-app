import numpy as np

from forensics.local_outliers import local_outlier_mask


def test_min_difference_ignores_tiny_bumps_on_an_even_grid():
    grid = np.full((7, 7), 1.0)
    grid[3, 3] = 1.2  # relatively huge on a perfectly even grid, but tiny

    assert local_outlier_mask(grid)[3, 3]
    assert not local_outlier_mask(grid, min_difference=1.0)[3, 3]


def test_min_difference_keeps_real_outliers():
    grid = np.full((7, 7), 1.0)
    grid[3, 3] = 5.0

    assert local_outlier_mask(grid, min_difference=1.0)[3, 3]
