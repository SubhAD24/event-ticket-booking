# Keep PostgreSQL operations visible

Use pg and parameterised SQL inside feature modules. A small withTransaction helper checks out one connection for the complete operation. The booking use case shows the lock, time check, inventory update and booking insert in execution order. Pure quantity rules run without PostgreSQL; database integration tests exercise concurrency and writes on the actual database engine.
