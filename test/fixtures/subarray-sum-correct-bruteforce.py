header = list(map(int, input().split()))
n = header[0]
k = header[1]
a = list(map(int, input().split()))
answer = 0
for i in range(n):
    total = 0
    for j in range(i, n):
        total += a[j]
        if total == k:
            answer += 1
print(answer)
