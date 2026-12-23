#include <math.h>
#include <stdlib.h>

// Dynamic time warping from Whisper decoder tokens to 20 ms audio frames.
// Penalize wandering outside the original cue, but allow timing corrections.
int align(int n, int m, const float *attention, const int *start,
          const int *end, int *out) {
    if (n <= 0 || m <= 0 || m > 1500) return -1;
    unsigned char *back = calloc((size_t)n, m);
    if (!back) return -1;
    float previous[1501], current[1501];
    for (int j = 0; j <= m; j++) previous[j] = j ? INFINITY : 0;
    for (int i = 0; i < n; i++) {
        current[0] = INFINITY;
        for (int j = 1; j <= m; j++) {
            float distance = fmaxf(0, fmaxf(start[i] - j, j - end[i]));
            float cost = -attention[i*m + j-1] + 0.001f * distance * distance;
            float diagonal = previous[j-1], left = current[j-1], up = previous[j] + 1;
            int step = diagonal <= left && diagonal <= up ? 0 : left <= up ? 1 : 2;
            current[j] = cost + (step == 0 ? diagonal : step == 1 ? left : up);
            back[i*m + j-1] = step;
        }
        for (int j = 0; j <= m; j++) previous[j] = current[j];
    }
    int j = m;
    for (int i = n-1; i >= 0; i--) {
        while (j > 1 && back[i*m + j-1] == 1) j--;
        out[i] = j-1;
        if (j > 1 && back[i*m + j-1] == 0) j--;
    }
    free(back);
    return 0;
}
