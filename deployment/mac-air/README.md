# WYX MacBook Air demo service

The launch agent runs the production WYX website on all local interfaces at
port 3000 and restarts it after login or an unexpected exit.

Public DNS must not be changed until an HTTPS gateway or secure tunnel can
reach this service from the internet. Do not expose PostgreSQL, MinIO, SSH, or
real participant data through the gateway.
