header = list(map(int, input().split()))
n, k = header[0], header[1]
a = list(map(int, input().split()))
prefix = 0
seen = {0: 1}
answer = 0
for value in a:
    prefix += value
    answer += seen.get(prefix - k, 0)
    seen[prefix] = seen.get(prefix, 0) + 1
print(answer)
